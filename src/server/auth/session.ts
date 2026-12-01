import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { authSecretOrNull, SESSION_COOKIE, SESSION_TTL_SECONDS, signSession, verifySession } from "./token";
import { verifyPassword } from "./password";
import { allowedEmails, authMode, openAccessIdentity } from "./mode";
import { getGoogleUser, getNeonAuth } from "./neon";
import { getDeps } from "../deps";
import { audit } from "../audit/log";

export interface Session {
  email: string;
}

export async function getSession(): Promise<Session | null> {
  const mode = authMode();
  if (mode === "none") return { email: openAccessIdentity() };
  if (mode === "google") {
    const user = await getGoogleUser();
    return user && allowedEmails().includes(user.email) ? { email: user.email } : null;
  }
  const jar = await cookies();
  return verifySession(jar.get(SESSION_COOKIE)?.value, authSecretOrNull());
}

/** Every protected page, action and API route calls this (proxy.ts is only an optimistic first check). */
export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  return s;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim();
}

const WINDOW_MINUTES = 15;
const MAX_FAILURES = 5;

export type LoginResult = { ok: true } | { ok: false; error: string };

export async function login(emailRaw: string, password: string): Promise<LoginResult> {
  const deps = await getDeps();
  const secret = authSecretOrNull();
  const adminEmail = deps.env.adminEmail;
  if (!secret || !adminEmail || !deps.env.adminPasswordHash) {
    return { ok: false, error: "Sign-in is not configured. Set AUTH_SECRET, ADMIN_EMAIL and ADMIN_PASSWORD_HASH (run `npm run setup:local`)." };
  }
  const email = emailRaw.trim().toLowerCase();
  const ip = await clientIp();
  const keys = [`ip:${ip}`, `email:${email}`];
  const since = new Date(deps.now().getTime() - WINDOW_MINUTES * 60_000);
  const failures = await deps.db.query<{ n: number }>(
    "select count(*)::int as n from login_attempts where key = any($1::text[]) and success = false and created_at > $2",
    [keys, since],
  );
  if (Number(failures.rows[0].n) >= MAX_FAILURES) {
    return { ok: false, error: `Too many failed attempts. Try again in ${WINDOW_MINUTES} minutes.` };
  }
  const ok = email === adminEmail && (await verifyPassword(password, deps.env.adminPasswordHash));
  for (const k of keys) await deps.db.query("insert into login_attempts (key, success) values ($1,$2)", [k, ok]);
  await audit(deps.db, { actor: email || "unknown", action: ok ? "LOGIN_SUCCEEDED" : "LOGIN_FAILED", ip });
  if (!ok) return { ok: false, error: "Email or password is incorrect." };
  const jar = await cookies();
  jar.set(SESSION_COOKIE, await signSession(email, secret), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return { ok: true };
}

export async function logout(): Promise<void> {
  const s = await getSession();
  if (authMode() === "google") {
    await getNeonAuth().signOut().catch((e: unknown) => console.error("[auth] sign-out", e));
  }
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  if (s) {
    const deps = await getDeps();
    await audit(deps.db, { actor: s.email, action: "LOGOUT" });
  }
}
