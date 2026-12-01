/**
 * Access mode (DECISIONS.md D-T7), read from env — safe to import from proxy.ts:
 *   AUTH_MODE=google   → "Continue with Google" via Neon Managed Better Auth, limited to an email allowlist
 *   AUTH_MODE=password (or legacy REQUIRE_LOGIN=true) → single manager email + password
 *   anything else      → open access (no login)
 */
export type AuthMode = "none" | "password" | "google";

export function authMode(): AuthMode {
  const m = (process.env.AUTH_MODE ?? "").trim().toLowerCase();
  if (m === "google") return "google";
  if (m === "password" || process.env.REQUIRE_LOGIN === "true") return "password";
  return "none";
}

export function loginRequired(): boolean {
  return authMode() !== "none";
}

/** Google accounts allowed in: ADMIN_EMAIL plus comma-separated ALLOWED_EMAILS. */
export function allowedEmails(): string[] {
  return [process.env.ADMIN_EMAIL ?? "", ...(process.env.ALLOWED_EMAILS ?? "").split(",")]
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/** Identity recorded on audit entries and manager decisions when login is off. */
export function openAccessIdentity(): string {
  return (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase() || "manager (open access)";
}
