import "server-only";
import { getNeonAuth } from "./neon-core";

export { getNeonAuth };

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
