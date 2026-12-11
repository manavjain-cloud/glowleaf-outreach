/**
 * Upload → validate → preview → launch. A campaign row only exists after a fully valid workbook is
 * explicitly launched; the launch transaction creates every invitation snapshot and initial email at once.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Deps } from "../deps-types";
import type { CampaignMode } from "../domain/types";
import { audit, recordEvent } from "../audit/log";
import { getSettings, timingConfigured, type AppSettings } from "../settings/service";
import { enqueueEmail, newRfcMessageId, replyAddress, senderAddress } from "../email/outbox";
import { renderCreatorEmail, renderValidationFailedEmail } from "../email/templates";
import { liveSendGate } from "../email/dispatch";
import { gmailConfigured } from "../config/env";
import { isPlaceholderEmail, isValidEmail, parseAndValidateWorkbook } from "../workbook/validate";
import type { ParsedWorkbook, WorkbookIssue } from "../workbook/types";
import { maybeQueueSummaries } from "../workflow/summaries";

export interface UploadRecord {
  id: string;
  filename: string;
  status: "VALID" | "INVALID";
  errors: WorkbookIssue[];
  warnings: WorkbookIssue[];
  parsed: ParsedWorkbook | null;
  uploadedAt: Date;
  uploadedBy: string;
  campaignId: string | null;
}

export async function storeUpload(deps: Deps, file: { name: string; bytes: Buffer }, actor: string): Promise<UploadRecord> {
  const now = deps.now();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
  const v = await parseAndValidateWorkbook(file.bytes, { today });
  const sha = createHash("sha256").update(file.bytes).digest("hex");
  const safeName = file.name.replace(/[^\w.\- ()]/g, "_").slice(0, 200) || "workbook.xlsx";
  const status = v.valid ? "VALID" : "INVALID";

  const id = await deps.db.tx(async (q) => {
    const r = await q.query<{ id: string }>(
      `insert into workbook_uploads (filename, size_bytes, sha256, status, errors, warnings, parsed, uploaded_by, uploaded_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
      [safeName, file.bytes.length, sha, status, JSON.stringify(v.errors), JSON.stringify(v.warnings), v.data ? JSON.stringify(v.data) : null, actor, now],
    );
    const uploadId = r.rows[0].id;
    await audit(q, { actor, action: v.valid ? "WORKBOOK_VALIDATED" : "WORKBOOK_REJECTED", entityType: "upload", entityId: uploadId, details: { filename: safeName, errors: v.errors.length, warnings: v.warnings.length, rows: v.rowCounts } });
    await recordEvent(q, { type: v.valid ? "VALIDATION_PASSED" : "VALIDATION_FAILED", actor, details: { uploadId, filename: safeName, errors: v.errors.length, warnings: v.warnings.length }, at: now });

    if (!v.valid) {
      // Tell the manager(s) named in the file, where a usable address exists. Nothing goes to creators.
      const settings = await getSettings(q, deps.env);
      const managers = await managerAddressesFromInvalidWorkbook(file.bytes);
      const live = liveSendGate(deps.env, settings).ok;
      const rendered = renderValidationFailedEmail(safeName, v.errors, `${deps.env.appUrl}/campaigns/new?upload=${uploadId}`);
      for (const m of managers) {
        if (live && isPlaceholderEmail(m)) continue;
        await enqueueEmail(q, {
          key: `validation:${uploadId}:${m}`, mode: live ? "LIVE" : "DEMO", kind: "VALIDATION_FAILED", audience: "MANAGER",
          campaignId: null, invitationId: null, to: m, from: senderAddress(settings), replyTo: null,
          subject: rendered.subject, text: rendered.text, rfcMessageId: newRfcMessageId(settings), runAt: now,
        });
      }
    }
    return uploadId;
  });
  return (await getUpload(deps, id))!;
}

/** Best-effort extraction of valid manager addresses from a workbook that failed validation. */
async function managerAddressesFromInvalidWorkbook(bytes: Buffer): Promise<string[]> {
  try {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(bytes as unknown as ArrayBuffer);
    const ws = wb.worksheets.find((w) => w.name.trim().toLowerCase() === "invitations");
    if (!ws) return [];
    let col = 0;
    ws.getRow(1).eachCell((c, n) => {
      if (String(c.value ?? "").trim().toLowerCase() === "manager_email") col = n;
    });
    if (!col) return [];
    const out = new Set<string>();
    for (let r = 2; r <= Math.min(ws.rowCount, 600); r++) {
      const raw = ws.getRow(r).getCell(col).value as unknown;
      const text = typeof raw === "string" ? raw : raw && typeof raw === "object" && "text" in raw ? String((raw as { text: unknown }).text) : "";
      const e = text.trim().toLowerCase();
      if (e && isValidEmail(e)) out.add(e);
    }
    return [...out].slice(0, 10);
  } catch {
    return [];
  }
}

export async function getUpload(deps: Deps, id: string): Promise<UploadRecord | null> {
  const r = await deps.db.query<Record<string, unknown>>(
    "select u.*, c.id as campaign_id from workbook_uploads u left join campaigns c on c.upload_id = u.id where u.id = $1",
    [id],
  );
  const row = r.rows[0];
  if (!row) return null;
  return {
    id: row.id as string,
    filename: row.filename as string,
    status: row.status as UploadRecord["status"],
    errors: row.errors as WorkbookIssue[],
    warnings: row.warnings as WorkbookIssue[],
    parsed: (row.parsed as ParsedWorkbook) ?? null,
    uploadedAt: row.uploaded_at as Date,
    uploadedBy: row.uploaded_by as string,
    campaignId: (row.campaign_id as string) ?? null,
  };
}

export interface UploadPreview {
  creatorCount: number;
  invitationCount: number;
  campaignNames: string[];
  initialExposure: number;
  maxExposure: number;
  creatorEmails: string[];
  managerEmails: string[];
  deadlines: string[];
  suppressed: { email: string; inviteCodes: string[] }[];
  placeholderAddresses: string[];
  rows: {
    inviteCode: string; creatorCode: string; creatorName: string; creatorEmail: string; campaign: string;
    deliverables: string; postDeadline: string; managerEmail: string; standardFee: number; maxFee: number; suppressed: boolean;
  }[];
}

export async function buildPreview(deps: Deps, parsed: ParsedWorkbook): Promise<UploadPreview> {
  const byCode = new Map(parsed.creators.map((c) => [c.creatorCode, c]));
  const emails = [...new Set(parsed.creators.map((c) => c.email))];
  const sup = emails.length
    ? (await deps.db.query<{ email: string }>("select email from creator_suppressions where email = any($1::text[])", [emails])).rows.map((r) => r.email)
    : [];
  const supSet = new Set(sup);
  const rows = parsed.invitations.map((i) => {
    const c = byCode.get(i.creatorCode)!;
    return {
      inviteCode: i.inviteCode, creatorCode: c.creatorCode, creatorName: c.name, creatorEmail: c.email, campaign: i.campaign,
      deliverables: i.deliverables, postDeadline: i.postDeadline, managerEmail: i.managerEmail, standardFee: c.standardFee, maxFee: c.maxFee,
      suppressed: supSet.has(c.email),
    };
  });
  const active = rows.filter((r) => !r.suppressed);
  return {
    creatorCount: new Set(rows.map((r) => r.creatorCode)).size,
    invitationCount: rows.length,
    campaignNames: [...new Set(rows.map((r) => r.campaign))],
    initialExposure: active.reduce((s, r) => s + r.standardFee, 0),
    maxExposure: active.reduce((s, r) => s + r.maxFee, 0),
    creatorEmails: [...new Set(rows.map((r) => r.creatorEmail))],
    managerEmails: [...new Set(rows.map((r) => r.managerEmail))],
    deadlines: [...new Set(rows.map((r) => r.postDeadline))].sort(),
    suppressed: sup.map((email) => ({ email, inviteCodes: rows.filter((r) => r.creatorEmail === email).map((r) => r.inviteCode) })),
    placeholderAddresses: [...new Set([...rows.map((r) => r.creatorEmail), ...rows.map((r) => r.managerEmail)].filter(isPlaceholderEmail))],
    rows,
  };
}

export class LaunchError extends Error {
  constructor(public reasons: string[]) {
    super(reasons.join(" "));
    this.name = "LaunchError";
  }
}

export interface LaunchReadiness {
  ok: boolean;
  reasons: string[];
}

export async function launchReadiness(deps: Deps, mode: CampaignMode, settings: AppSettings, preview: UploadPreview | null): Promise<LaunchReadiness> {
  const reasons: string[] = [];
  if (!timingConfigured(settings)) reasons.push("Configure the reply-wait and reminder timing in Settings before launching.");
  if (mode === "LIVE") {
    const gate = liveSendGate(deps.env, settings);
    reasons.push(...gate.reasons.map((r) => `Live mode: ${r}.`));
    if (!deps.classifiers.gemini) reasons.push("Live mode: Gemini (GEMINI_API_KEY and GEMINI_MODEL) must be configured.");
    if (!settings.ai.geminiDataAcknowledged) reasons.push("Live mode: acknowledge the Gemini free-tier data terms in Settings.");
    if (preview?.placeholderAddresses.length) reasons.push(`Live mode refuses placeholder addresses: ${preview.placeholderAddresses.join(", ")}.`);
    if (!gmailConfigured(deps.env) && !deps.env.resendWebhookSecret) reasons.push("Live mode: RESEND_WEBHOOK_SECRET is required to receive replies.");
  }
  return { ok: reasons.length === 0, reasons };
}

export async function launchCampaign(deps: Deps, uploadId: string, mode: CampaignMode, actor: string, confirmation: string): Promise<string> {
  const upload = await getUpload(deps, uploadId);
  if (!upload) throw new LaunchError(["Upload not found."]);
  if (upload.status !== "VALID" || !upload.parsed) throw new LaunchError(["This workbook failed validation; nothing can be sent."]);
  if (upload.campaignId) throw new LaunchError(["This workbook has already been launched."]);
  const settings = await getSettings(deps.db, deps.env);
  const preview = await buildPreview(deps, upload.parsed);
  const ready = await launchReadiness(deps, mode, settings, preview);
  if (!ready.ok) throw new LaunchError(ready.reasons);
  if (mode === "LIVE" && confirmation.trim() !== `SEND ${preview.invitationCount}`) {
    throw new LaunchError([`Type "SEND ${preview.invitationCount}" to confirm sending real emails.`]);
  }

  const now = deps.now();
  const parsed = upload.parsed;
  const campaignId = await deps.db.tx(async (q) => {
    const name = preview.campaignNames.length === 1 ? preview.campaignNames[0] : `${preview.campaignNames[0]} +${preview.campaignNames.length - 1}`;
    const c = await q.query<{ id: string }>(
      `insert into campaigns (upload_id, name, mode, status, initial_wait_minutes, post_reminder_wait_minutes, summary_target_minutes,
          deal_target_minutes, currency, timezone, lower_fee_policy, escalation_subject_policy, confidence_threshold, created_by, uploaded_at, launched_at)
       values ($1,$2,$3,'RUNNING',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id`,
      [
        uploadId, name, mode, settings.timing.initialWaitMinutes, settings.timing.postReminderWaitMinutes, settings.timing.summaryTargetMinutes,
        settings.timing.dealTargetMinutes, settings.feeCurrency, settings.timing.timezone, settings.lowerFeePolicy, settings.escalationSubjectPolicy,
        settings.ai.confidenceThreshold, actor, upload.uploadedAt, now,
      ],
    );
    const campaignId = c.rows[0].id;
    const creatorIds = new Map<string, string>();
    for (const cr of parsed.creators) {
      const r = await q.query<{ id: string }>(
        `insert into creators (creator_code, name, email, niche, standard_fee, max_fee, created_at, updated_at) values ($1,$2,$3,$4,$5,$6,$7,$7)
         on conflict (creator_code) do update set name = excluded.name, email = excluded.email, niche = excluded.niche,
           standard_fee = excluded.standard_fee, max_fee = excluded.max_fee, updated_at = excluded.updated_at
         returning id`,
        [cr.creatorCode, cr.name, cr.email, cr.niche, cr.standardFee, cr.maxFee, now],
      );
      creatorIds.set(cr.creatorCode, r.rows[0].id);
    }
    const byCode = new Map(parsed.creators.map((x) => [x.creatorCode, x]));
    const supSet = new Set(preview.suppressed.map((s) => s.email));
    for (const i of parsed.invitations) {
      const cr = byCode.get(i.creatorCode)!;
      const suppressed = supSet.has(cr.email);
      const token = randomBytes(16).toString("base64url");
      const inv = await q.query<{ id: string }>(
        `insert into invitations (campaign_id, invite_code, row_number, creator_id, creator_code, creator_name, creator_email, creator_niche,
            campaign_name, deliverables, post_deadline, manager_email, standard_fee, max_fee, status, final_status, final_reason, offered_fee,
            reply_token, finalized_at, last_activity_at, created_at, updated_at)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$13,$18,$19,$20,$20,$20) returning id`,
        [
          campaignId, i.inviteCode, i.rowNumber, creatorIds.get(cr.creatorCode), cr.creatorCode, cr.name, cr.email, cr.niche,
          i.campaign, i.deliverables, i.postDeadline, i.managerEmail, cr.standardFee, cr.maxFee,
          suppressed ? "DECLINED" : "INVITED", suppressed ? "DECLINED" : null, suppressed ? "SUPPRESSED" : null, token,
          suppressed ? now : null, now,
        ],
      );
      const invitationId = inv.rows[0].id;
      const rendered = renderCreatorEmail({
        template: "INVITE",
        facts: { inviteCode: i.inviteCode, creatorName: cr.name, creatorNiche: cr.niche, campaign: i.campaign, deliverables: i.deliverables, postDeadline: i.postDeadline },
        fee: cr.standardFee, currency: settings.feeCurrency,
      });
      await q.query("insert into email_threads (invitation_id, subject_root) values ($1,$2)", [invitationId, rendered.subject]);
      if (suppressed) {
        await recordEvent(q, { campaignId, invitationId, type: "DECISION", toStatus: "DECLINED", ruleId: "R9_ALREADY_SUPPRESSED", actor, details: { explanation: "Creator previously opted out; no email sent." }, at: now });
        continue;
      }
      await enqueueEmail(q, {
        key: `invite:${invitationId}`, mode, kind: "INVITE", audience: "CREATOR", campaignId, invitationId, to: cr.email,
        from: senderAddress(settings), replyTo: replyAddress(token, settings), subject: rendered.subject, text: rendered.text,
        headers: { "X-Glowleaf-Invite": i.inviteCode }, feeAmount: cr.standardFee, guardWaitVersion: 0, expectsReply: true,
        rfcMessageId: newRfcMessageId(settings), runAt: now,
      });
      await recordEvent(q, { campaignId, invitationId, type: "INVITATION_CREATED", toStatus: "INVITED", ruleId: "R1_STANDARD_FEE", actor, details: { offeredFee: cr.standardFee }, at: now });
    }
    await recordEvent(q, { campaignId, type: "CAMPAIGN_LAUNCHED", actor, details: { mode, invitations: parsed.invitations.length, uploadId }, at: now });
    await audit(q, { actor, action: "CAMPAIGN_LAUNCHED", entityType: "campaign", entityId: campaignId, details: { mode, invitations: parsed.invitations.length } });
    return campaignId;
  });
  await maybeQueueSummaries(deps, campaignId); // e.g. every creator was already suppressed
  return campaignId;
}
