import { z } from "zod";
import type { Queryable } from "../db/adapter";
import { gmailConfigured, type EnvConfig } from "../config/env";

/** Operational settings stored in app_settings (key "app"). Defaults never invent business policy. */
export const SettingsSchema = z.object({
  feeCurrency: z.string().regex(/^[A-Z]{3}$/).nullable(),
  timing: z.object({
    initialWaitMinutes: z.number().int().min(1).max(60 * 24 * 14).nullable(),
    postReminderWaitMinutes: z.number().int().min(1).max(60 * 24 * 14).nullable(),
    summaryTargetMinutes: z.number().int().min(1),
    dealTargetMinutes: z.number().int().min(1),
    timezone: z.string().min(1),
    configuredAt: z.string().nullable(),
    configuredBy: z.string().nullable(),
  }),
  sender: z.object({
    fromName: z.string().min(1).max(80),
    fromEmail: z.string().email().nullable(),
    inboundDomain: z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/).nullable(),
    /** Gmail mode only: replies go to plus-addresses of this mailbox. Derived from env, never edited. */
    replyMailbox: z.string().nullable().default(null),
  }),
  liveSending: z.object({
    enabled: z.boolean(),
    approvedBy: z.string().nullable(),
    approvedAt: z.string().nullable(),
  }),
  dailySendCap: z.number().int().min(1).max(10_000),
  escalationSubjectPolicy: z.enum(["ID_FIRST", "PDF_LITERAL"]),
  lowerFeePolicy: z.enum(["ESCALATE", "ACCEPT_REQUESTED"]),
  ai: z.object({
    geminiDataAcknowledged: z.boolean(),
    acknowledgedBy: z.string().nullable(),
    acknowledgedAt: z.string().nullable(),
    confidenceThreshold: z.number().min(0.3).max(0.99),
    aiWording: z.boolean(),
  }),
});
export type AppSettings = z.infer<typeof SettingsSchema>;

export function defaultSettings(env: Pick<EnvConfig, "feeCurrency" | "resendFromEmail" | "resendInboundDomain">): AppSettings {
  return {
    feeCurrency: env.feeCurrency && /^[A-Z]{3}$/.test(env.feeCurrency) ? env.feeCurrency : null,
    timing: {
      initialWaitMinutes: null, // must be configured (DECISIONS D-B16)
      postReminderWaitMinutes: null,
      summaryTargetMinutes: 120, // PDF: "within two hours of the upload"
      dealTargetMinutes: 24 * 60, // PDF: "deals to close in a day"
      timezone: "Asia/Kolkata", // display only; Glowleaf is in Mumbai — editable
      configuredAt: null,
      configuredBy: null,
    },
    sender: {
      fromName: "Glowleaf Team",
      fromEmail: extractAddress(env.resendFromEmail),
      inboundDomain: env.resendInboundDomain,
      replyMailbox: null,
    },
    liveSending: { enabled: false, approvedBy: null, approvedAt: null },
    dailySendCap: 80, // below Resend Free's 100/day (which also counts inbound)
    escalationSubjectPolicy: "ID_FIRST",
    lowerFeePolicy: "ESCALATE",
    ai: { geminiDataAcknowledged: false, acknowledgedBy: null, acknowledgedAt: null, confidenceThreshold: 0.6, aiWording: true },
  };
}

function extractAddress(v: string | null): string | null {
  if (!v) return null;
  const m = /<([^>]+)>/.exec(v);
  return (m ? m[1] : v).trim().toLowerCase() || null;
}

function deepMerge<T>(base: T, patch: unknown): T {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    const b = out[k];
    out[k] = b && typeof b === "object" && !Array.isArray(b) && v && typeof v === "object" ? deepMerge(b, v) : v;
  }
  return out as T;
}

export async function getSettings(q: Queryable, env: EnvConfig): Promise<AppSettings> {
  const r = await q.query<{ value: unknown }>("select value from app_settings where key = 'app'");
  const merged = deepMerge(defaultSettings(env), r.rows[0]?.value ?? {});
  const parsed = SettingsSchema.safeParse(merged);
  const settings = parsed.success ? parsed.data : defaultSettings(env);
  // In Gmail mode the sender and reply mailbox are always the connected account.
  const mailbox = gmailConfigured(env) ? env.gmailUser : null;
  return { ...settings, sender: { ...settings.sender, ...(mailbox ? { fromEmail: mailbox } : {}), replyMailbox: mailbox } };
}

export async function saveSettings(q: Queryable, env: EnvConfig, next: AppSettings, actor: string): Promise<AppSettings> {
  const value = SettingsSchema.parse(next);
  await q.query(
    `insert into app_settings (key, value, updated_by, updated_at) values ('app', $1, $2, now())
     on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`,
    [JSON.stringify(value), actor],
  );
  return value;
}

export function timingConfigured(s: AppSettings): boolean {
  return s.timing.initialWaitMinutes !== null && s.timing.postReminderWaitMinutes !== null && s.timing.configuredAt !== null;
}
