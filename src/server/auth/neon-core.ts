/** Neon Managed Better Auth instance, shared by proxy.ts and server code (no "server-only" import here). */
import { createNeonAuth } from "@neon/auth/next/server";

type NeonAuth = ReturnType<typeof createNeonAuth>;
const g = globalThis as unknown as { __neonAuth?: NeonAuth };

/** Lazily created so builds and non-Google modes never need the Neon Auth env vars. */
export function getNeonAuth(): NeonAuth {
  if (!g.__neonAuth) {
    const baseUrl = process.env.NEON_AUTH_BASE_URL;
    const secret = process.env.NEON_AUTH_COOKIE_SECRET;
    if (!baseUrl || !secret || secret.length < 32) {
      throw new Error("Google sign-in needs NEON_AUTH_BASE_URL and NEON_AUTH_COOKIE_SECRET (32+ chars).");
    }
    g.__neonAuth = createNeonAuth({ baseUrl, cookies: { secret }, logLevel: "warn" });
  }
  return g.__neonAuth;
}
