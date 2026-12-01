/** In-memory end-to-end harness: real SQL (PGlite), fake clock, simulated transports, mock classifier. */
import { createPgliteDb } from "@/server/db/adapter";
import { runMigrations } from "@/server/db/migrate";
import { readEnv, type EnvConfig } from "@/server/config/env";
import type { Deps } from "@/server/deps-types";
import { SimulatedTransport, type OutboundEmail, type Transport } from "@/server/email/transport";
import { MockClassifier } from "@/server/ai/mock";
import type { Classifier } from "@/server/ai/classifier";
import { defaultSettings, saveSettings, type AppSettings } from "@/server/settings/service";
import { launchCampaign, storeUpload } from "@/server/campaigns/service";
import { drainJobs } from "@/server/workflow/processor";
import { simulateReply } from "@/server/demo/simulator";
import { loadInvitation, mapInvitation } from "@/server/workflow/records";

export class SpyTransport implements Transport {
  readonly name = "resend" as const;
  sent: OutboundEmail[] = [];
  async send(e: OutboundEmail) {
    this.sent.push(e);
    return { providerId: `live_${this.sent.length}` };
  }
}

export async function makeHarness(opts: { env?: Partial<NodeJS.ProcessEnv>; settings?: (s: AppSettings) => AppSettings; gemini?: Classifier | null } = {}) {
  const db = await createPgliteDb("memory://");
  await runMigrations(db);
  let clock = new Date("2026-12-01T09:00:00.000Z");
  const env: EnvConfig = readEnv({ APP_URL: "http://localhost:3000", DEMO_MODE: "true", ...opts.env } as NodeJS.ProcessEnv);
  const demo = new SimulatedTransport();
  const live = new SpyTransport();
  const mock = new MockClassifier();
  const deps: Deps = { db, env, now: () => new Date(clock), transports: { DEMO: demo, LIVE: live }, classifiers: { gemini: opts.gemini ?? null, mock } };
  const base = defaultSettings(env);
  let settings: AppSettings = {
    ...base,
    feeCurrency: "INR",
    timing: { ...base.timing, initialWaitMinutes: 50, postReminderWaitMinutes: 50, configuredAt: clock.toISOString(), configuredBy: "test" },
  };
  if (opts.settings) settings = opts.settings(settings);
  await saveSettings(db, env, settings, "test");

  const h = {
    db, deps, demo, live, mock, env,
    advance(minutes: number) { clock = new Date(clock.getTime() + minutes * 60_000); },
    drain: () => drainJobs(deps),
    async upload(bytes: Buffer, name = "test.xlsx") { return storeUpload(deps, { name, bytes }, "manager@test"); },
    async launch(bytes: Buffer, mode: "DEMO" | "LIVE" = "DEMO", confirm = "") {
      const u = await h.upload(bytes);
      if (u.status !== "VALID") throw new Error(`Upload invalid: ${JSON.stringify(u.errors)}`);
      const id = await launchCampaign(deps, u.id, mode, "manager@test", confirm);
      await h.drain();
      return id;
    },
    async inv(campaignId: string, code: string) {
      const r = await db.query("select * from invitations where campaign_id = $1 and invite_code = $2", [campaignId, code]);
      return mapInvitation(r.rows[0]);
    },
    async reply(campaignId: string, code: string, text: string) {
      const i = await h.inv(campaignId, code);
      const r = await simulateReply(deps, i.id, text, "test");
      await h.drain();
      return { ingest: r, inv: (await loadInvitation(db, i.id))! };
    },
    async outbox(where = "true", params: unknown[] = []) {
      return (await db.query<Record<string, unknown>>(`select * from email_outbox where ${where} order by created_at, id`, params)).rows;
    },
    sentTo: (email: string) => demo.sent.filter((m) => m.to === email),
  };
  return h;
}
export type Harness = Awaited<ReturnType<typeof makeHarness>>;
