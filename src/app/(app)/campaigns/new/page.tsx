import Link from "next/link";
import { AlertTriangle, Download, ShieldCheck, XCircle } from "lucide-react";
import { getDeps } from "@/server/deps";
import { buildPreview, getUpload, launchReadiness } from "@/server/campaigns/service";
import { getSettings, timingConfigured } from "@/server/settings/service";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, Td, Th } from "@/components/ui/table";
import { PageHeader } from "@/components/app/page-header";
import { Metric } from "@/components/app/metric";
import { UploadDropzone } from "@/components/app/upload-dropzone";
import { LaunchForm } from "./launch-form";
import { fmtDate, fmtDuration, fmtFee } from "@/lib/utils";
import type { WorkbookIssue } from "@/server/workbook/types";

export const metadata = { title: "New campaign" };

function IssueTable({ issues, tone }: { issues: WorkbookIssue[]; tone: "error" | "warning" }) {
  return (
    <Table>
      <thead><tr><Th>Sheet</Th><Th>Row</Th><Th>Field</Th><Th>Problem</Th><Th>Suggested correction</Th></tr></thead>
      <tbody>
        {issues.map((i, k) => (
          <tr key={k}>
            <Td className="whitespace-nowrap">{i.sheet}</Td>
            <Td className="gl-num">{i.row ?? "—"}</Td>
            <Td className="font-mono text-xs">{i.field ?? "—"}</Td>
            <Td className={tone === "error" ? "text-danger" : "text-amber"}>{i.problem}</Td>
            <Td className="text-muted">{i.suggestion}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export default async function NewCampaign({ searchParams }: { searchParams: Promise<{ upload?: string }> }) {
  const deps = await getDeps();
  const { upload: uploadId } = await searchParams;
  const upload = uploadId && /^[0-9a-f-]{36}$/i.test(uploadId) ? await getUpload(deps, uploadId) : null;
  const settings = await getSettings(deps.db, deps.env);

  if (!upload) {
    return (
      <div className="space-y-8">
        <PageHeader label="New campaign" title="Upload workbook" description="The whole file is validated first. If anything is wrong, nothing goes out to any creator." actions={<Button asChild size="sm"><a href="/api/template"><Download /> Template (.xlsx)</a></Button>} />
        <UploadDropzone />
        {!timingConfigured(settings) && (
          <p className="rounded-xl border border-amber/40 bg-amber/5 px-4 py-3 text-sm text-amber">
            Before launching, set the reply and reminder timing in <Link className="underline" href="/settings">Settings</Link>. The brief does not define these intervals, so they are never assumed.
          </p>
        )}
      </div>
    );
  }

  if (upload.status === "INVALID") {
    return (
      <div className="space-y-8">
        <PageHeader label="Validation failed" title="Nothing was sent" description={<>The workbook <b className="font-medium text-fg">{upload.filename}</b> has {upload.errors.length} problem{upload.errors.length === 1 ? "" : "s"}. Outreach is blocked for the entire file until every error is fixed.</>}
          actions={<Button asChild size="sm"><a href={`/api/uploads/${upload.id}/report`}><Download /> Validation report (CSV)</a></Button>} />
        <Card className="border-danger/40">
          <CardHeader label="Errors" title={<span className="flex items-center gap-2 text-danger"><XCircle className="h-5 w-5" /> {upload.errors.length} blocking error(s)</span>} />
          <IssueTable issues={upload.errors} tone="error" />
          <p className="mt-4 text-xs text-muted">Each valid manager email found in the file has been sent this report (in demo mode the email is simulated and appears in Activity).</p>
        </Card>
        {upload.warnings.length > 0 && (
          <Card><CardHeader label="Also noted" title={`${upload.warnings.length} warning(s)`} /><IssueTable issues={upload.warnings} tone="warning" /></Card>
        )}
        <div>
          <div className="gl-label mb-3">Upload a corrected workbook</div>
          <UploadDropzone />
        </div>
      </div>
    );
  }

  const preview = await buildPreview(deps, upload.parsed!);
  const [demoReady, liveReady] = await Promise.all([launchReadiness(deps, "DEMO", settings, preview), launchReadiness(deps, "LIVE", settings, preview)]);
  return (
    <div className="space-y-8">
      <PageHeader label="Validation passed" title="Review & launch" description={<>Workbook <b className="font-medium text-fg">{upload.filename}</b> is complete and consistent. Review the preview — nothing is sent until you launch.</>}
        actions={upload.campaignId ? <Button asChild variant="primary"><Link href={`/campaigns/${upload.campaignId}`}>Open launched campaign</Link></Button> : <Button asChild size="sm"><a href={`/api/uploads/${upload.id}/report`}><Download /> Report</a></Button>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Creators" value={preview.creatorCount} />
        <Metric label="Invitations" value={preview.invitationCount} />
        <Metric label="Initial fee exposure" value={fmtFee(preview.initialExposure, settings.feeCurrency)} hint="Sum of standard fees (first offers)" />
        <Metric label="Max approved exposure" value={fmtFee(preview.maxExposure, settings.feeCurrency)} hint="Hard ceiling the agent can never exceed" />
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card>
          <CardHeader label="Campaigns" />
          <ul className="space-y-1.5 text-sm">{preview.campaignNames.map((n) => <li key={n}>{n}</li>)}</ul>
          <div className="gl-label mb-2 mt-5">Posting deadlines</div>
          <ul className="space-y-1 text-sm">{preview.deadlines.map((d) => <li key={d} className="gl-num">{fmtDate(d)}</li>)}</ul>
        </Card>
        <Card>
          <CardHeader label="Manager emails" />
          <ul className="space-y-1.5 break-all text-sm">{preview.managerEmails.map((e) => <li key={e}>{e}</li>)}</ul>
          <div className="gl-label mb-2 mt-5">Creator emails ({preview.creatorEmails.length})</div>
          <ul className="max-h-36 space-y-1 overflow-y-auto break-all text-sm text-muted">{preview.creatorEmails.map((e) => <li key={e}>{e}</li>)}</ul>
        </Card>
        <Card>
          <CardHeader label="Opt-outs & warnings" />
          {preview.suppressed.length ? (
            <ul className="space-y-1.5 text-sm text-amber">{preview.suppressed.map((s) => <li key={s.email}>{s.email} — previously opted out ({s.inviteCodes.join(", ")} will not be emailed)</li>)}</ul>
          ) : <p className="text-sm text-muted">No existing opt-outs among these creators.</p>}
          {preview.placeholderAddresses.length > 0 && (
            <p className="mt-3 flex gap-2 text-sm text-info"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {preview.placeholderAddresses.length} placeholder address(es) — demo only; live mode refuses them.</p>
          )}
          <p className="mt-3 text-sm text-muted">{upload.warnings.length} validation warning(s){upload.warnings.length ? " listed below" : ""}.</p>
        </Card>
      </div>

      <Card>
        <CardHeader label="Invitations" title={`${preview.invitationCount} invitation${preview.invitationCount === 1 ? "" : "s"} joined to creators by creator_id`} />
        <Table>
          <thead><tr><Th>Invite</Th><Th>Creator</Th><Th>Campaign</Th><Th>Deliverables</Th><Th>Deadline</Th><Th className="text-right">Standard</Th><Th className="text-right">Max</Th><Th>Manager</Th></tr></thead>
          <tbody>
            {preview.rows.map((r) => (
              <tr key={r.inviteCode}>
                <Td className="font-mono text-xs">{r.inviteCode}</Td>
                <Td><div>{r.creatorName}</div><div className="text-xs text-muted">{r.creatorEmail}</div>{r.suppressed && <Badge tone="amber" className="mt-1">Opted out</Badge>}</Td>
                <Td>{r.campaign}</Td>
                <Td className="text-muted">{r.deliverables}</Td>
                <Td className="gl-num whitespace-nowrap">{fmtDate(r.postDeadline)}</Td>
                <Td className="gl-num text-right">{fmtFee(r.standardFee)}</Td>
                <Td className="gl-num text-right">{fmtFee(r.maxFee)}</Td>
                <Td className="text-xs text-muted">{r.managerEmail}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      {upload.warnings.length > 0 && <Card><CardHeader label="Warnings" title="Non-blocking notes" /><IssueTable issues={upload.warnings} tone="warning" /></Card>}

      {!upload.campaignId && (
        <Card className="gl-glow">
          <CardHeader label="Launch" title={<span className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-accent" /> Launch outreach</span>} />
          <div className="mb-5 grid gap-3 text-sm text-muted sm:grid-cols-3">
            <div>Reminder after <b className="font-medium text-fg">{fmtDuration(settings.timing.initialWaitMinutes)}</b> without a reply</div>
            <div>Close as NO_RESPONSE <b className="font-medium text-fg">{fmtDuration(settings.timing.postReminderWaitMinutes)}</b> after the reminder</div>
            <div>Fee currency: <b className="font-medium text-fg">{settings.feeCurrency ?? "not configured"}</b></div>
          </div>
          <LaunchForm uploadId={upload.id} invitationCount={preview.invitationCount} demo={demoReady} live={liveReady} envDemo={deps.env.demoMode} />
        </Card>
      )}
    </div>
  );
}
