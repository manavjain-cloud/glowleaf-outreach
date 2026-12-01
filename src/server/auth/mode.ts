/**
 * Login is OFF unless REQUIRE_LOGIN=true (owner's decision, 2026-12-01; see DECISIONS.md D-T7).
 * With login off every page is open to anyone with the link and actions are attributed to ADMIN_EMAIL.
 * Live email still needs DEMO_MODE=false, LIVE_EMAIL_ENABLED=true, Settings approval and typed confirmation.
 * Safe to import from proxy.ts (no node-only imports).
 */
export function loginRequired(): boolean {
  return process.env.REQUIRE_LOGIN === "true";
}

/** Identity recorded on audit entries and manager decisions when login is off. */
export function openAccessIdentity(): string {
  return (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase() || "manager (open access)";
}
