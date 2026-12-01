import ExcelJS from "exceljs";
import { NextResponse } from "next/server";
import { getSession } from "@/server/auth/session";
import { getDeps } from "@/server/deps";
import { getCampaign, listInvitations } from "@/server/queries";
import { buildSummaryLines, loadSummaryRows } from "@/server/workflow/summaries";
import { toCsv } from "@/server/reports/csv";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const deps = await getDeps();
  const campaign = await getCampaign(deps, id);
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const format = new URL(req.url).searchParams.get("format") ?? "txt";
  const slug = campaign.name.replace(/[^\w-]+/g, "-").slice(0, 60);
  const invitations = await listInvitations(deps, id);
  const header = ["invite_id", "final_status", "agreed_fee", "creator_id", "creator_name", "creator_email", "campaign", "deliverables", "post_deadline", "manager_email", "standard_fee", "max_fee", "internal_status", "reason", "approved_terms", "mode"];
  const rows = invitations.map((i) => [
    i.inviteCode, i.finalStatus ?? "IN_PROGRESS", i.status === "CONFIRMED" && i.agreedFee !== null ? i.agreedFee : "-", i.creatorCode, i.creatorName, i.creatorEmail,
    i.campaignName, i.deliverables, i.postDeadline, i.managerEmail, i.standardFee, i.maxFee, i.status, i.finalReason ?? "", i.approvedTerms ?? "", campaign.mode,
  ]);

  if (format === "txt") {
    const lines = buildSummaryLines(await loadSummaryRows(deps.db, id));
    return new NextResponse(lines.join("\n") + "\n", { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="creator-outreach-summary-${slug}.txt"` } });
  }
  if (format === "csv") {
    return new NextResponse(toCsv([header, ...rows]), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="campaign-report-${slug}.csv"` } });
  }
  if (format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    wb.creator = "Glowleaf outreach agent";
    const ws = wb.addWorksheet("Report");
    ws.addRow(header).font = { bold: true };
    for (const r of rows) ws.addRow(r.map((v) => (typeof v === "string" && /^[=+\-@]/.test(v) ? `'${v}` : v)));
    ws.columns.forEach((c) => (c.width = 18));
    const meta = wb.addWorksheet("Campaign");
    meta.addRows([["Campaign", campaign.name], ["Mode", campaign.mode], ["Uploaded", campaign.uploadedAt.toISOString()], ["All final at", campaign.allFinalAt?.toISOString() ?? "—"], ["Currency", campaign.currency ?? "not configured"]]);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(buf, { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="campaign-report-${slug}.xlsx"` } });
  }
  return NextResponse.json({ error: "Unknown format" }, { status: 400 });
}
