import { NextResponse } from "next/server";
import { getDeps } from "@/server/deps";

/** Liveness probe. Reveals no configuration or data. */
export async function GET() {
  try {
    const deps = await getDeps();
    await deps.db.query("select 1");
    return NextResponse.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
