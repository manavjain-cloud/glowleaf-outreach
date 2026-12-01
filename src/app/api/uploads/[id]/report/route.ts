import { NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";
import { getDeps } from "@/server/deps";
import { getUpload } from "@/server/campaigns/service";
import { toCsv } from "@/server/reports/csv";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const upload = await getUpload(await getDeps(), id).catch(() => null);
  if (!upload) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const rows = [...upload.errors, ...upload.warnings].map((i) => [i.severity.toUpperCase(), i.sheet, i.row ?? "", i.field ?? "", i.problem, i.suggestion]);
  const csv = toCsv([["severity", "sheet", "row", "field", "problem", "suggested_correction"], ...rows]);
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="validation-report-${upload.filename.replace(/[^\w.-]/g, "_")}.csv"`,
    },
  });
}
