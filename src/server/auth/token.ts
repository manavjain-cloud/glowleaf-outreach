/** JWT helpers usable from both proxy.ts and server code (no node-only imports). */
import { jwtVerify, SignJWT } from "jose";

export const SESSION_COOKIE = "gl_session";
export const SESSION_TTL_SECONDS = 8 * 60 * 60;

function key(secret: string) {
  return new TextEncoder().encode(secret);
}

export function authSecretOrNull(): string | null {
  const s = process.env.AUTH_SECRET;
  return s && s.length >= 32 ? s : null;
}

export async function signSession(email: string, secret: string): Promise<string> {
  return new SignJWT({ role: "manager" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(email)
    .setIssuedAt()
    .setIssuer("glowleaf-outreach")
    .setAudience("glowleaf-manager")
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(key(secret));
}

export async function verifySession(token: string | undefined, secret: string | null): Promise<{ email: string } | null> {
  if (!token || !secret) return null;
  try {
    const { payload } = await jwtVerify(token, key(secret), { issuer: "glowleaf-outreach", audience: "glowleaf-manager", algorithms: ["HS256"] });
    return typeof payload.sub === "string" ? { email: payload.sub } : null;
  } catch {
    return null;
  }
}
