import "server-only";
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

/** The signed-in Google user (allowed or not), or null. */
export async function getGoogleUser(): Promise<{ email: string; name: string | null } | null> {
  try {
    const { data } = await getNeonAuth().getSession();
    const email = data?.user?.email?.trim().toLowerCase();
    return email ? { email, name: data?.user?.name ?? null } : null;
  } catch (e) {
    console.error("[auth] Neon Auth session lookup failed", e);
    return null;
  }
}
