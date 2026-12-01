/** Typed, lazily-read server configuration. Never import from client components. */
export interface EnvConfig {
  appUrl: string;
  authSecret: string | null;
  adminEmail: string | null;
  adminPasswordHash: string | null;
  geminiApiKey: string | null;
  geminiModel: string | null;
  resendApiKey: string | null;
  resendWebhookSecret: string | null;
  resendFromEmail: string | null;
  resendInboundDomain: string | null;
  feeCurrency: string | null;
  liveEmailEnabled: boolean;
  demoMode: boolean;
  cronSecret: string | null;
  isProduction: boolean;
}

const s = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

export function readEnv(source: NodeJS.ProcessEnv = process.env): EnvConfig {
  return {
    appUrl: (s(source.APP_URL) ?? "http://localhost:3000").replace(/\/$/, ""),
    authSecret: s(source.AUTH_SECRET),
    adminEmail: s(source.ADMIN_EMAIL)?.toLowerCase() ?? null,
    adminPasswordHash: s(source.ADMIN_PASSWORD_HASH),
    geminiApiKey: s(source.GEMINI_API_KEY),
    geminiModel: s(source.GEMINI_MODEL),
    resendApiKey: s(source.RESEND_API_KEY),
    resendWebhookSecret: s(source.RESEND_WEBHOOK_SECRET),
    resendFromEmail: s(source.RESEND_FROM_EMAIL),
    resendInboundDomain: s(source.RESEND_INBOUND_DOMAIN)?.toLowerCase() ?? null,
    feeCurrency: s(source.FEE_CURRENCY)?.toUpperCase() ?? null,
    liveEmailEnabled: source.LIVE_EMAIL_ENABLED === "true",
    // Demo mode is the safe default; only an explicit "false" turns it off.
    demoMode: source.DEMO_MODE !== "false",
    cronSecret: s(source.CRON_SECRET),
    isProduction: source.NODE_ENV === "production",
  };
}
