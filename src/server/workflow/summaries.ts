/**
 * Consolidated "Creator outreach summary" (PDF R11). Queued exactly once per (campaign, manager) as soon
 * as every invitation holds one of the four final statuses. Unique constraint + row lock prevent duplicates.
 */
import type { Deps } from "../deps-types";
import type { Queryable } from "../db/adapter";
import { recordEvent } from "../audit/log";
import { num } from "../rules/fees";
import { getSettings } from "../settings/service";
import { enqueueEmail, newRfcMessageId, senderAddress } from "../email/outbox";
import { renderSummaryEmail, summaryLine } from "../email/templates";
import { loadCampaign } from "./records";

export interface SummaryRow {
  inviteCode: string;
  finalStatus: string | null;
  agreedFee: number | null;
  managerEmail: string;
}

export function buildSummaryLines(rows: SummaryRow[]): string[] {
  return rows.map((r) => summaryLine(r.inviteCode, r.finalStatus ?? "PENDING", r.agreedFee));
}

export async function loadSummaryRows(q: Queryable, campaignId: string): Promise<SummaryRow[]> {
  const r = await q.query<{ invite_code: string; final_status: string | null; agreed_fee: string | null; manager_email: string }>(
    "select invite_code, final_status, agreed_fee, manager_email from invitations where campaign_id = $1 order by row_number",
    [campaignId],
  );
  return r.rows.map((x) => ({ inviteCode: x.invite_code, finalStatus: x.final_status, agreedFee: x.agreed_fee === null ? null : num(x.agreed_fee), managerEmail: x.manager_email.toLowerCase() }));
}

export async function maybeQueueSummaries(deps: Deps, campaignId: string): Promise<number> {
  const now = deps.now();
  return deps.db.tx(async (q) => {
    const campaign = await loadCampaign(q, campaignId, true);
    if (!campaign || campaign.status !== "RUNNING") return 0;
    const open = await q.query<{ n: number }>("select count(*)::int as n from invitations where campaign_id = $1 and final_status is null", [campaignId]);
    if (Number(open.rows[0].n) > 0) return 0;
    if (!campaign.allFinalAt) {
      await q.query("update campaigns set all_final_at = $2 where id = $1", [campaignId, now]);
      await recordEvent(q, { campaignId, type: "ALL_INVITATIONS_FINAL", details: { minutesSinceUpload: Math.round((now.getTime() - campaign.uploadedAt.getTime()) / 60_000) }, at: now });
    }
    const settings = await getSettings(q, deps.env);
    const rows = await loadSummaryRows(q, campaignId);
    const managers = [...new Set(rows.map((r) => r.managerEmail))];
    let queued = 0;
    for (const manager of managers) {
      const lines = buildSummaryLines(rows.filter((r) => r.managerEmail === manager));
      const rendered = renderSummaryEmail(lines, `${deps.env.appUrl}/campaigns/${campaignId}`);
      const ins = await q.query<{ id: string }>(
        `insert into campaign_summaries (campaign_id, manager_email, lines, body_text, created_at) values ($1,$2,$3,$4,$5)
         on conflict (campaign_id, manager_email) do nothing returning id`,
        [campaignId, manager, JSON.stringify(lines), rendered.text, now],
      );
      if (!ins.rows[0]) continue;
      const outboxId = await enqueueEmail(q, {
        key: `summary:${campaignId}:${manager}`, mode: campaign.mode, kind: "SUMMARY", audience: "MANAGER", campaignId, invitationId: null,
        to: manager, from: senderAddress(settings), replyTo: null, subject: rendered.subject, text: rendered.text,
        rfcMessageId: newRfcMessageId(settings), runAt: now,
      });
      await q.query("update campaign_summaries set outbox_id = $2 where id = $1", [ins.rows[0].id, outboxId]);
      await recordEvent(q, { campaignId, type: "SUMMARY_QUEUED", details: { manager, lines: lines.length }, at: now });
      queued++;
    }
    return queued;
  });
}
