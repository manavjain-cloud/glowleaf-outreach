/**
 * TEST-ONLY configuration for the local e2e / preview server (port 3100, fresh embedded database).
 * These credentials exist only for this throwaway local server and are not used anywhere else.
 */
export const E2E_PORT = 3100;
export const E2E_EMAIL = "e2e.manager@glowleaf.test";
export const E2E_PASSWORD = "e2e-only-Glowleaf-local-0001";
export const E2E_AUTH_SECRET = "e2e-only-auth-secret-not-for-production-0123456789";
export const E2E_CRON_SECRET = "e2e-only-cron-secret";
