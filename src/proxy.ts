import { NextResponse, type NextRequest } from "next/server";
import { authSecretOrNull, SESSION_COOKIE, verifySession } from "./server/auth/token";
import { loginRequired } from "./server/auth/mode";

/**
 * Optimistic auth gate. Pages, server actions and API routes re-check the session themselves.
 * Public: /login, the signature-verified Resend webhook, the Bearer-protected job tick, health, static assets.
 */
export async function proxy(request: NextRequest) {
  if (!loginRequired()) return NextResponse.next();
  const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value, authSecretOrNull());
  if (session) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!login|api/webhooks|api/jobs/tick|api/health|_next/static|_next/image|favicon.ico|icon.svg|robots.txt).*)"],
};
