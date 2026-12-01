import { NextResponse, type NextRequest } from "next/server";
import { authMode } from "@/server/auth/mode";
import { getNeonAuth } from "@/server/auth/neon";

/** Proxies Neon Managed Better Auth (Google OAuth) when AUTH_MODE=google; 404 otherwise. */
type Ctx = { params: Promise<{ path: string[] }> };
async function handle(method: "GET" | "POST", req: NextRequest, ctx: Ctx) {
  if (authMode() !== "google") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const handlers = getNeonAuth().handler() as unknown as Record<string, (r: NextRequest, c: Ctx) => Promise<Response>>;
  return handlers[method](req, ctx);
}
export const GET = (req: NextRequest, ctx: Ctx) => handle("GET", req, ctx);
export const POST = (req: NextRequest, ctx: Ctx) => handle("POST", req, ctx);
