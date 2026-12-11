"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { login, logout, requireSession } from "@/server/auth/session";
import { getDeps } from "@/server/deps";
import { audit } from "@/server/audit/log";
import { launchCampaign, LaunchError } from "@/server/campaigns/service";
import { fastForwardTimers, SCENARIOS, simulateReply, SimulatorError } from "@/server/demo/simulator";
import { addEscalationNote, escalateManually, ManagerInputError, recordManagerDecision } from "@/server/escalations/service";
import { retryOutbox } from "@/server/email/dispatch";
import { suppressEmailAddress } from "@/server/workflow/apply";
import { processDueJobs } from "@/server/workflow/processor";
import { ensureTicker } from "@/server/workflow/ticker";
import { maybeQueueSummaries } from "@/server/workflow/summaries";
import { getSettings, saveSettings } from "@/server/settings/service";
import { GeminiClassifier, listGeminiModels } from "@/server/ai/gemini";
import { isValidEmail } from "@/server/workbook/validate";

export interface ActionState {
  ok: boolean;
  message?: string;
  errors?: string[];
  /** Login only: echoed back so the email field is not cleared after a failed attempt. */
  email?: string;
}

const fail = (...errors: string[]): ActionState => ({ ok: false, errors });
const done = (message: string): ActionState => ({ ok: true, message });

function refresh() {
  revalidatePath("/", "layout");
}

async function runInBackground() {
  const deps = await getDeps();
  after(() => processDueJobs(deps).catch((e) => console.error("[action] processing", e)));
}

function known(e: unknown): string | null {
  if (e instanceof LaunchError || e instanceof ManagerInputError || e instanceof SimulatorError) return e.message;
  return null;
}

// ------------------------------------------------------------------ auth

export async function loginAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const email = String(form.get("email") ?? "");
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { ...fail("Enter your email and password."), email: email.slice(0, 254) };
  const r = await login(email, password);
  if (!r.ok) return { ...fail(r.error), email: email.slice(0, 254) };
  redirect("/");
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}

// ------------------------------------------------------------------ campaigns

export async function launchCampaignAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const parsed = z.object({ uploadId: z.string().uuid(), mode: z.enum(["DEMO", "LIVE"]), confirmation: z.string().max(40).default("") }).safeParse({
    uploadId: form.get("uploadId"), mode: form.get("mode"), confirmation: form.get("confirmation") ?? "",
  });
  if (!parsed.success) return fail("Invalid launch request.");
  let id: string;
  try {
    const deps = await getDeps();
    id = await launchCampaign(deps, parsed.data.uploadId, parsed.data.mode, s.email, parsed.data.confirmation);
    // Dispatch the first invitations right away so the manager sees progress immediately.
    await processDueJobs(deps, { maxJobs: 40, budgetMs: 20_000 });
    await ensureTicker(deps);
  } catch (e) {
    if (e instanceof LaunchError) return fail(...e.reasons);
    console.error("[launch]", e);
    return fail("The campaign could not be launched. Nothing was sent.");
  }
  refresh();
  redirect(`/campaigns/${id}`);
}

export async function processNowAction(): Promise<ActionState> {
  await requireSession();
  const deps = await getDeps();
  const r = await processDueJobs(deps, { maxJobs: 100, budgetMs: 25_000 });
  refresh();
  return done(`Processed ${r.processed} due action(s)${r.failed ? `, ${r.failed} will retry` : ""}${r.deferred ? `, ${r.deferred} deferred` : ""}.`);
}

// ------------------------------------------------------------------ demo simulator

export async function simulateReplyAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const invitationId = String(form.get("invitationId") ?? "");
  const scenarioId = String(form.get("scenario") ?? "");
  let text = String(form.get("text") ?? "");
  try {
    const deps = await getDeps();
    if (scenarioId && scenarioId !== "custom") {
      const scenario = SCENARIOS.find((x) => x.id === scenarioId);
      if (!scenario) return fail("Unknown scenario.");
      const { loadInvitation } = await import("@/server/workflow/records");
      const inv = await loadInvitation(deps.db, invitationId);
      if (!inv) return fail("Invitation not found.");
      text = scenario.text(inv);
    }
    const r = await simulateReply(deps, invitationId, text, s.email);
    await processDueJobs(deps, { maxJobs: 30, budgetMs: 20_000 });
    refresh();
    return done(r.status === "ROUTED" ? `Simulated reply processed: “${text.slice(0, 80)}${text.length > 80 ? "…" : ""}”` : `Reply ${r.status.toLowerCase()}.`);
  } catch (e) {
    const msg = known(e);
    if (msg) return fail(msg);
    console.error("[simulate]", e);
    return fail("The simulated reply could not be processed.");
  }
}

export async function fastForwardAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  try {
    const deps = await getDeps();
    const n = await fastForwardTimers(deps, String(form.get("campaignId")), s.email);
    await processDueJobs(deps, { maxJobs: 60, budgetMs: 20_000 });
    refresh();
    return done(n ? `Fast-forwarded ${n} waiting timer(s) and processed them.` : "No waiting timers to fast-forward.");
  } catch (e) {
    return fail(known(e) ?? "Fast-forward failed.");
  }
}

// ------------------------------------------------------------------ escalations & recovery

const DecisionForm = z.object({
  escalationId: z.string().uuid(),
  decision: z.enum(["APPROVE_TERMS", "REJECT_TERMS", "ALTERNATIVE", "DECLINE_COLLABORATION"]),
  fee: z.string().trim().optional(),
  terms: z.string().trim().max(2000).optional(),
  notes: z.string().trim().max(4000).optional(),
});

export async function managerDecisionAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const p = DecisionForm.safeParse(Object.fromEntries(form));
  if (!p.success) return fail("Invalid decision form.");
  const fee = p.data.fee ? Number(p.data.fee.replace(/,/g, "")) : null;
  if (p.data.decision !== "DECLINE_COLLABORATION" && (fee === null || !Number.isFinite(fee))) return fail("Enter the exact fee to proceed at.");
  try {
    const deps = await getDeps();
    const r = await recordManagerDecision(deps, p.data.escalationId, { decision: p.data.decision, fee, terms: p.data.terms || null, notes: p.data.notes || null }, s.email);
    await processDueJobs(deps, { maxJobs: 20, budgetMs: 15_000 });
    await ensureTicker(deps); // the creator may reply, so the timer must be running
    refresh();
    return done(`Decision recorded. Invitation is now ${r.newStatus.replace(/_/g, " ").toLowerCase()}.`);
  } catch (e) {
    const msg = known(e);
    if (msg) return fail(msg);
    console.error("[decision]", e);
    return fail("The decision could not be saved. Nothing was sent.");
  }
}

export async function addNoteAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  try {
    await addEscalationNote(await getDeps(), String(form.get("escalationId")), String(form.get("note") ?? ""), s.email);
    refresh();
    return done("Note added. Notes are internal and never change the invitation.");
  } catch (e) {
    return fail(known(e) ?? "Note could not be saved.");
  }
}

export async function escalateManuallyAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  try {
    const deps = await getDeps();
    await escalateManually(deps, String(form.get("invitationId")), s.email, String(form.get("reason") ?? "Manual handling requested").slice(0, 500));
    await processDueJobs(deps, { maxJobs: 10 });
    refresh();
    return done("Escalated to the manager.");
  } catch (e) {
    return fail(known(e) ?? "Could not escalate.");
  }
}

export async function retryOutboxAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  try {
    const deps = await getDeps();
    await retryOutbox(deps, String(form.get("outboxId")), s.email);
    await processDueJobs(deps, { maxJobs: 10 });
    await ensureTicker(deps);
    refresh();
    return done("Retry queued with the original idempotency key (no duplicate delivery).");
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function addSuppressionAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!isValidEmail(email)) return fail("Enter a valid email address.");
  const deps = await getDeps();
  const result = { escalationId: null, outboxIds: [] as string[], affectedCampaigns: [] as string[] };
  await deps.db.tx((q) => suppressEmailAddress(q, deps, email, { reason: "MANUAL", sourceInvitationId: null, sourceMessageId: null, actor: s.email }, result));
  for (const c of new Set(result.affectedCampaigns)) await maybeQueueSummaries(deps, c);
  await audit(deps.db, { actor: s.email, action: "SUPPRESSION_ADDED", entityType: "email", entityId: email });
  await runInBackground();
  refresh();
  return done(`${email} will never be emailed again.`);
}

// ------------------------------------------------------------------ settings

const TimingForm = z.object({
  initialWaitMinutes: z.coerce.number().int().min(1).max(20160),
  postReminderWaitMinutes: z.coerce.number().int().min(1).max(20160),
  summaryTargetMinutes: z.coerce.number().int().min(1).max(10080),
  dealTargetMinutes: z.coerce.number().int().min(1).max(43200),
  timezone: z.string().min(1).max(64),
});

export async function saveTimingAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const p = TimingForm.safeParse(Object.fromEntries(form));
  if (!p.success) return fail(...p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  try {
    new Intl.DateTimeFormat("en", { timeZone: p.data.timezone });
  } catch {
    return fail("Unknown time zone (use an IANA name such as Asia/Kolkata).");
  }
  const deps = await getDeps();
  const cur = await getSettings(deps.db, deps.env);
  await saveSettings(deps.db, deps.env, { ...cur, timing: { ...p.data, configuredAt: new Date().toISOString(), configuredBy: s.email } }, s.email);
  await audit(deps.db, { actor: s.email, action: "SETTINGS_TIMING", details: p.data });
  refresh();
  const total = p.data.initialWaitMinutes + p.data.postReminderWaitMinutes;
  return done(total > p.data.summaryTargetMinutes
    ? `Saved. Note: a silent creator needs ${total} min to reach NO_RESPONSE, beyond the ${p.data.summaryTargetMinutes}-min summary target.`
    : "Timing policy saved. It applies to campaigns launched from now on.");
}

const GeneralForm = z.object({
  feeCurrency: z.string().trim().toUpperCase().regex(/^([A-Z]{3})?$/, "Use a 3-letter ISO code such as INR"),
  fromName: z.string().trim().min(1).max(80),
  fromEmail: z.string().trim().toLowerCase().max(254),
  inboundDomain: z.string().trim().toLowerCase().max(253),
  dailySendCap: z.coerce.number().int().min(1).max(10000),
  escalationSubjectPolicy: z.enum(["ID_FIRST", "PDF_LITERAL"]),
  lowerFeePolicy: z.enum(["ESCALATE", "ACCEPT_REQUESTED"]),
  confidenceThreshold: z.coerce.number().min(0.3).max(0.99),
  aiWording: z.enum(["on", "off"]).default("off"),
});

export async function saveGeneralSettingsAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const p = GeneralForm.safeParse({ ...Object.fromEntries(form), aiWording: form.get("aiWording") === "on" ? "on" : "off" });
  if (!p.success) return fail(...p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  const d = p.data;
  if (d.fromEmail && !isValidEmail(d.fromEmail)) return fail("Sender address is not a valid email.");
  if (d.inboundDomain && !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d.inboundDomain)) return fail("Inbound domain is not a valid domain name.");
  const deps = await getDeps();
  const cur = await getSettings(deps.db, deps.env);
  await saveSettings(deps.db, deps.env, {
    ...cur,
    feeCurrency: d.feeCurrency || null,
    sender: { ...cur.sender, fromName: d.fromName, fromEmail: d.fromEmail || null, inboundDomain: d.inboundDomain || null },
    dailySendCap: d.dailySendCap,
    escalationSubjectPolicy: d.escalationSubjectPolicy,
    lowerFeePolicy: d.lowerFeePolicy,
    ai: { ...cur.ai, confidenceThreshold: d.confidenceThreshold, aiWording: d.aiWording === "on" },
  }, s.email);
  await audit(deps.db, { actor: s.email, action: "SETTINGS_GENERAL", details: d });
  refresh();
  return done("Settings saved. Running campaigns keep the policy they were launched with.");
}

export async function setLiveSendingAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const enable = form.get("enable") === "true";
  const deps = await getDeps();
  if (enable && String(form.get("confirmation") ?? "").trim() !== "ENABLE LIVE SENDING") return fail('Type "ENABLE LIVE SENDING" to confirm.');
  if (enable && (deps.env.demoMode || !deps.env.liveEmailEnabled)) return fail("Live sending is locked by the server environment (DEMO_MODE=false and LIVE_EMAIL_ENABLED=true are required).");
  const cur = await getSettings(deps.db, deps.env);
  await saveSettings(deps.db, deps.env, { ...cur, liveSending: enable ? { enabled: true, approvedBy: s.email, approvedAt: new Date().toISOString() } : { enabled: false, approvedBy: null, approvedAt: null } }, s.email);
  await audit(deps.db, { actor: s.email, action: enable ? "LIVE_SENDING_ENABLED" : "LIVE_SENDING_DISABLED" });
  refresh();
  return done(enable ? "Live sending approved. Real emails are sent only for campaigns you launch in live mode." : "Live sending switched off.");
}

export async function acknowledgeGeminiAction(_prev: ActionState, form: FormData): Promise<ActionState> {
  const s = await requireSession();
  const ack = form.get("ack") === "on";
  const deps = await getDeps();
  const cur = await getSettings(deps.db, deps.env);
  await saveSettings(deps.db, deps.env, { ...cur, ai: { ...cur.ai, geminiDataAcknowledged: ack, acknowledgedBy: ack ? s.email : null, acknowledgedAt: ack ? new Date().toISOString() : null } }, s.email);
  await audit(deps.db, { actor: s.email, action: ack ? "GEMINI_DATA_ACKNOWLEDGED" : "GEMINI_DATA_ACK_WITHDRAWN" });
  refresh();
  return done(ack ? "Acknowledgement recorded." : "Acknowledgement withdrawn; live AI processing is blocked.");
}

export async function testGeminiAction(): Promise<ActionState> {
  await requireSession();
  const deps = await getDeps();
  const { geminiApiKey, geminiModel } = deps.env;
  if (!geminiApiKey) return fail("GEMINI_API_KEY is not set.");
  try {
    const models = await listGeminiModels(geminiApiKey.split(",")[0].trim());
    if (!geminiModel) return fail(`GEMINI_MODEL is not set. Models available to this key: ${models.slice(0, 15).join(", ")}`);
    if (!models.includes(geminiModel)) return fail(`Model "${geminiModel}" is not available to this key. Available: ${models.slice(0, 15).join(", ")}`);
    // Synthetic message only — no creator data is sent by this test.
    const r = await new GeminiClassifier(geminiApiKey, geminiModel).classify({
      inviteCode: "TEST-001", campaign: "Synthetic test", deliverables: "1 Reel", offeredFee: 10000, currency: null,
      lastSystemAsk: "the initial invitation at 10000", subject: "Re: [TEST-001] test", creatorText: "Happy to do this for 12k, but I'd like exclusivity.",
    });
    if (!r.ok) return fail(`Gemini call failed: ${r.error}`);
    return done(`Gemini OK (${r.latencyMs} ms): intent ${r.value.primary_intent}, fee ${r.value.requested_fee}, exclusivity ${r.value.requests_exclusivity}.`);
  } catch (e) {
    return fail((e as Error).message);
  }
}

export async function testResendAction(): Promise<ActionState> {
  await requireSession();
  const deps = await getDeps();
  if (!deps.env.resendApiKey) return fail("RESEND_API_KEY is not set.");
  try {
    const res = await fetch("https://api.resend.com/domains", { headers: { authorization: `Bearer ${deps.env.resendApiKey}` }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return fail(`Resend returned HTTP ${res.status}. Check the API key (a sending-only key cannot list domains).`);
    const json = (await res.json()) as { data?: { name: string; status: string; capabilities?: Record<string, string> }[] };
    const list = (json.data ?? []).map((d) => `${d.name}: ${d.status}${d.capabilities ? ` (${Object.entries(d.capabilities).map(([k, v]) => `${k} ${v}`).join(", ")})` : ""}`);
    return done(list.length ? `Resend domains — ${list.join("; ")}` : "Key works, but no domains are configured in Resend.");
  } catch (e) {
    return fail((e as Error).message);
  }
}

/** Logs in to Gmail (send + inbox) and emails a test message to the connected mailbox itself. */
export async function testGmailAction(): Promise<ActionState> {
  await requireSession();
  const deps = await getDeps();
  const { gmailUser, gmailAppPassword } = deps.env;
  if (!gmailUser || !gmailAppPassword) return fail("Set GMAIL_USER and GMAIL_APP_PASSWORD in Vercel, then redeploy.");
  try {
    const { GmailTransport } = await import("@/server/email/transport");
    const transport = new GmailTransport(gmailUser, gmailAppPassword);
    await transport.verify();
    const { ImapFlow } = await import("imapflow");
    const imap = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user: gmailUser, pass: gmailAppPassword }, logger: false });
    await imap.connect();
    await imap.logout();
    await transport.send({
      from: `Glowleaf Team <${gmailUser}>`, to: gmailUser, subject: "Glowleaf test email",
      text: "Gmail is connected: the app can send from this address and read replies in this inbox.",
      headers: {}, idempotencyKey: `gmail-test-${Date.now()}`,
    });
    return done(`Gmail works. A test email was sent to ${gmailUser}.`);
  } catch (e) {
    return fail(`Gmail failed: ${(e as Error).message}`);
  }
}
