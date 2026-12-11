import type { Deps } from "./deps-types";
import { pendingMigrations } from "./db/migrate";
import { getSettings, timingConfigured, type AppSettings } from "./settings/service";
import { liveSendGate } from "./email/dispatch";

export interface ReadinessCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
  scope: "core" | "live";
}

export interface Operational {
  overdueJobs: number;
  pendingJobs: number;
  failedEmails: number;
  pendingEscalations: number;
  unroutedReplies: number;
}

export async function getOperational(deps: Deps): Promise<Operational> {
  const overdueCutoff = new Date(deps.now().getTime() - 10 * 60_000);
  const r = await deps.db.query<Record<string, number>>(
    `select
       (select count(*)::int from workflow_jobs where status = 'PENDING' and run_at < $1) as overdue,
       (select count(*)::int from workflow_jobs where status in ('PENDING','RUNNING')) as pending,
       (select count(*)::int from email_outbox where status in ('FAILED','BLOCKED')) as failed,
       (select count(*)::int from manager_escalations where status = 'PENDING') as escalations,
       (select count(*)::int from email_messages where direction = 'INBOUND' and routing_status <> 'ROUTED') as unrouted`,
    [overdueCutoff],
  );
  const row = r.rows[0];
  return { overdueJobs: row.overdue, pendingJobs: row.pending, failedEmails: row.failed, pendingEscalations: row.escalations, unroutedReplies: row.unrouted };
}

export async function getReadiness(deps: Deps): Promise<{ checks: ReadinessCheck[]; settings: AppSettings; liveReady: boolean; dbKind: string }> {
  const { env } = deps;
  const checks: ReadinessCheck[] = [];
  let settings: AppSettings;
  try {
    await deps.db.query("select 1");
    const pending = await pendingMigrations(deps.db);
    checks.push({ id: "db", label: "Database", ok: pending.length === 0, scope: "core", detail: `${deps.db.kind === "pg" ? "PostgreSQL (Neon)" : "Embedded PGlite (local demo only)"}${pending.length ? ` — pending migrations: ${pending.join(", ")}; run npm run db:migrate` : " — migrations current"}` });
    settings = await getSettings(deps.db, env);
  } catch (e) {
    checks.push({ id: "db", label: "Database", ok: false, scope: "core", detail: `Unavailable: ${(e as Error).message}` });
    throw e;
  }
  if (process.env.AUTH_MODE === "google") {
    const allowed = [env.adminEmail, ...(process.env.ALLOWED_EMAILS ?? "").split(",").map((e) => e.trim())].filter(Boolean);
    checks.push({ id: "auth", label: "Manager sign-in (Google)", ok: !!(process.env.NEON_AUTH_BASE_URL && (process.env.NEON_AUTH_COOKIE_SECRET ?? "").length >= 32 && allowed.length), scope: "core", detail: `Continue with Google, allowed: ${allowed.join(", ") || "nobody — set ADMIN_EMAIL / ALLOWED_EMAILS"}` });
  } else if (process.env.REQUIRE_LOGIN === "true" || process.env.AUTH_MODE === "password") {
    checks.push({ id: "auth", label: "Manager sign-in", ok: !!(env.authSecret && env.authSecret.length >= 32 && env.adminEmail && env.adminPasswordHash), scope: "core", detail: env.adminEmail ? `Manager account ${env.adminEmail}` : "ADMIN_EMAIL / ADMIN_PASSWORD_HASH / AUTH_SECRET missing" });
  } else {
    checks.push({ id: "auth", label: "Manager sign-in", ok: true, scope: "core", detail: "Login disabled (owner's choice): anyone with the link has full access. Set REQUIRE_LOGIN=true to turn it back on." });
  }
  checks.push({ id: "timing", label: "Reply & reminder timing", ok: timingConfigured(settings), scope: "core", detail: timingConfigured(settings) ? `Reminder after ${settings.timing.initialWaitMinutes} min, close after a further ${settings.timing.postReminderWaitMinutes} min` : "Not configured — required before any launch" });
  checks.push({ id: "scheduler", label: "Scheduler trigger (CRON_SECRET)", ok: !!env.cronSecret, scope: "core", detail: env.cronSecret ? "/api/jobs/tick is protected; GitHub Actions / Vercel cron can call it" : "Set CRON_SECRET so the external 5-minute trigger can run due actions" });
  checks.push({ id: "currency", label: "Fee currency", ok: !!settings.feeCurrency, scope: "live", detail: settings.feeCurrency ?? "Not set — the workbook has no currency column" });
  checks.push({ id: "gemini", label: "Gemini API", ok: !!(env.geminiApiKey && env.geminiModel), scope: "live", detail: env.geminiApiKey ? (env.geminiModel ? `Model ${env.geminiModel}` : "GEMINI_MODEL missing") : "GEMINI_API_KEY missing — demo uses the labelled mock classifier" });
  checks.push({ id: "gemini-ack", label: "Gemini free-tier data acknowledgement", ok: settings.ai.geminiDataAcknowledged, scope: "live", detail: settings.ai.geminiDataAcknowledged ? `Acknowledged by ${settings.ai.acknowledgedBy}` : "Required before real creator emails are sent to Gemini" });
  if (env.gmailUser) {
    checks.push({ id: "gmail", label: "Gmail account", ok: !!env.gmailAppPassword, scope: "live", detail: env.gmailAppPassword ? `Sends and receives as ${env.gmailUser} (replies are read from its inbox)` : `${env.gmailUser} — GMAIL_APP_PASSWORD missing` });
  } else {
    checks.push({ id: "resend", label: "Resend API key", ok: !!env.resendApiKey, scope: "live", detail: env.resendApiKey ? "Configured" : "RESEND_API_KEY missing" });
    checks.push({ id: "sender", label: "Verified sender address", ok: !!settings.sender.fromEmail, scope: "live", detail: settings.sender.fromEmail ?? "Set RESEND_FROM_EMAIL on a domain verified in Resend" });
    checks.push({ id: "inbound", label: "Inbound reply domain", ok: !!settings.sender.inboundDomain, scope: "live", detail: settings.sender.inboundDomain ? `Replies go to reply+<token>@${settings.sender.inboundDomain}` : "Set RESEND_INBOUND_DOMAIN (receiving enabled, MX record added)" });
    checks.push({ id: "webhook", label: "Resend webhook secret", ok: !!env.resendWebhookSecret, scope: "live", detail: env.resendWebhookSecret ? `Endpoint ${env.appUrl}/api/webhooks/resend` : "RESEND_WEBHOOK_SECRET missing" });
  }
  checks.push({ id: "app-url", label: "Public HTTPS URL", ok: env.appUrl.startsWith("https://"), scope: "live", detail: env.appUrl });
  const gate = liveSendGate(env, settings);
  checks.push({ id: "live-gate", label: "Live sending switches", ok: gate.ok, scope: "live", detail: gate.ok ? `Approved by ${settings.liveSending.approvedBy}` : gate.reasons.join("; ") });
  const liveReady = checks.filter((c) => c.scope === "live" || c.id === "db" || c.id === "timing").every((c) => c.ok);
  return { checks, settings, liveReady, dbKind: deps.db.kind };
}
