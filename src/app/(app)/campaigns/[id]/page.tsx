import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, MailWarning } from "lucide-react";
import { getDeps } from "@/server/deps";
import { finalCount, getCampaign, listEvents, listInvitations, listOutbox, listSummaries } from "@/server/queries";
import { SCENARIOS } from "@/server/demo/simulator";
import { isFinal } from "@/server/domain/types";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/app/page-header";
import { Metric, ProgressBar } from "@/components/app/metric";
import { SlaPanel } from "@/components/app/sla";
import { ModeBadge } from "@/components/app/status-badge";
import { InvitationTable } from "@/components/app/invitation-table";
import { SimulatorPanel } from "@/components/app/simulator-panel";
import { Timeline } from "@/components/app/timeline";
import { LiveRefresher } from "@/components/app/live-refresher";
import { CopyButton } from "@/components/app/copy-button";
import { EscalateButton, FastForwardButton, ProcessNowButton, RetryEmailButton } from "@/components/app/small-forms";
import { fmtDateTime, humanize } from "@/lib/utils";

export const metadata = { title: "Campaign" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const deps = await getDeps();
  const campaign = await getCampaign(deps, id);
  if (!campaign) notFound();
  const [invitations, events, problems, summaries, timers] = await Promise.all([
    listInvitations(deps, id),
    listEvents(deps, { campaignId: id, limit: 120 }),
    listOutbox(deps, { campaignId: id, problemsOnly: true }),
    listSummaries(deps, id),
    deps.db.query<{ reminders: number; closes: number; next: Date | null }>(
      `select count(*) filter (where i.reminder_count = 0)::int as reminders, count(*) filter (where i.reminder_count = 1)::int as closes, min(j.run_at) as next
       from workflow_jobs j join invitations i on i.id = j.invitation_id where j.campaign_id = $1 and j.kind = 'NO_REPLY_CHECK' and j.status = 'PENDING'`,
      [id],
    ),
  ]);
  const now = deps.now();
  const c = campaign.counts;
  const done = finalCount(c);
  const t = timers.rows[0];
  const tz = campaign.timezone;
  const lastClosed = invitations.every((i) => i.finalizedAt) && invitations.length ? new Date(Math.max(...invitations.map((i) => i.finalizedAt!.getTime()))) : null;
  const closedInDay = invitations.filter((i) => i.finalizedAt && i.finalizedAt.getTime() - campaign.uploadedAt.getTime() <= campaign.dealTargetMinutes * 60_000).length;
  const firstSummary = summaries.length && summaries.every((s) => s.sent_at) ? new Date(Math.max(...summaries.map((s) => s.sent_at!.getTime()))) : null;
  const errored = invitations.filter((i) => i.hasDispatchError && !isFinal(i.status) && i.status !== "ESCALATION_PENDING");
  const simTargets = invitations.filter((i) => i.status !== "INVITED").map((i) => ({ id: i.id, inviteCode: i.inviteCode, creatorName: i.creatorName, status: i.status }));

  return (
    <div className="space-y-8">
      {(c.open > 0 || campaign.status === "RUNNING") && <LiveRefresher campaignId={id} />}
      <PageHeader
        label={`Campaign · uploaded ${fmtDateTime(campaign.uploadedAt, tz)}`}
        title={campaign.name}
        description={<span className="flex flex-wrap items-center gap-2"><ModeBadge mode={campaign.mode} /><Badge tone={campaign.status === "COMPLETED" ? "green" : "leaf"}>{campaign.status === "COMPLETED" ? "Summary delivered" : "Running"}</Badge>{c.open > 0 && campaign.status === "COMPLETED" && <Badge tone="amber">{c.open} follow-up(s) after manager decisions</Badge>}</span>}
        actions={<>
          <ProcessNowButton />
          {campaign.mode === "DEMO" && <FastForwardButton campaignId={id} />}
          <Button asChild size="sm"><a href={`/api/reports/${id}?format=xlsx`}><Download /> XLSX</a></Button>
        </>}
      />

      {campaign.mode === "DEMO" && (
        <p className="rounded-xl border border-info/30 bg-info/5 px-4 py-3 text-xs text-info">Demo campaign: no real email is sent. Messages below marked “simulated” were generated in the simulator and processed by the same AI interpretation and rules engine as live replies.</p>
      )}

      <div>
        <div className="mb-2 flex items-center justify-between text-xs text-muted"><span>{done} of {c.total} invitations accounted for</span><span>{Math.round((done / Math.max(1, c.total)) * 100)}%</span></div>
        <ProgressBar value={done} total={c.total} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <SlaPanel title="Summary target" subtitle="Upload → consolidated summary delivered (PDF: within two hours)" startedAt={campaign.uploadedAt} targetMinutes={campaign.summaryTargetMinutes} finishedAt={firstSummary} now={now} finishedLabel="Took" />
        <SlaPanel title="Deal-closure target" subtitle={`Upload → every invitation closed (PDF: within a day) · ${closedInDay}/${c.total} closed inside target`} startedAt={campaign.uploadedAt} targetMinutes={campaign.dealTargetMinutes} finishedAt={lastClosed} now={now} finishedLabel="Took" />
      </div>
      <p className="-mt-4 text-xs text-muted">Both targets depend on creators replying and on manager decisions; the app measures them and never guarantees them.</p>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <Metric label="Awaiting reply" value={c.awaitingReply} tone="info" />
        <Metric label="Reminders pending" value={t.reminders} hint={t.next ? `next check ${fmtDateTime(t.next, tz)}` : undefined} />
        <Metric label="Clarifying" value={c.awaitingClarification} />
        <Metric label="Negotiating" value={c.negotiating + c.reminderSent} />
        <Metric label="Confirmed" value={c.confirmed} tone="green" />
        <Metric label="Declined" value={c.declined} tone="red" />
        <Metric label="No response" value={c.noResponse} />
        <Metric label="Escalated" value={c.escalated + c.escalationPending} tone="amber" />
      </div>

      {(problems.length > 0 || errored.length > 0) && (
        <Card className="border-danger/40">
          <CardHeader label="Needs attention" title={<span className="flex items-center gap-2 text-danger"><MailWarning className="h-5 w-5" /> Failed or blocked emails</span>} />
          <p className="mb-4 text-sm text-muted">These emails were not sent and are not shown as sent. The summary waits until every invitation is accounted for.</p>
          <ul className="divide-y divide-line">
            {problems.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="text-sm"><span className="font-mono text-xs">{p.inviteCode ?? "batch"}</span> · {humanize(p.kind)} → {p.to} <Badge tone="red" className="ml-1">{p.status}</Badge></div>
                  <div className="mt-1 text-xs text-danger/90">{p.lastError}</div>
                </div>
                <div className="flex gap-2">
                  <RetryEmailButton outboxId={p.id} />
                  {p.invitationId && errored.some((e) => e.id === p.invitationId) && <EscalateButton invitationId={p.invitationId} />}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHeader label="Invitations" title="Every invitation, individually tracked" />
        <InvitationTable
          tz={tz}
          currency={campaign.currency}
          rows={invitations.map((i) => ({
            id: i.id, inviteCode: i.inviteCode, creatorName: i.creatorName, creatorEmail: i.creatorEmail, campaign: i.campaignName, offeredFee: i.offeredFee,
            standardFee: i.standardFee, currentFee: i.requestedFee ?? i.offeredFee, agreedFee: i.agreedFee, status: i.status, lastActivity: i.lastActivityAt.toISOString(),
            postDeadline: i.postDeadline, hasError: i.hasDispatchError,
          }))}
        />
      </Card>

      {campaign.mode === "DEMO" && (
        <Card className="border-info/30">
          <CardHeader label="Demo · simulated inbox" title="Simulate a creator reply" />
          <SimulatorPanel targets={simTargets} scenarios={SCENARIOS.map((s) => ({ id: s.id, label: s.label }))} />
          <p className="mt-4 text-xs text-muted">To simulate silence, use “Demo: skip waiting time”: due reminders are sent, and invitations already reminded close as NO_RESPONSE.</p>
        </Card>
      )}

      <div className="grid gap-3 lg:grid-cols-[1fr_1.2fr]">
        <Card>
          <CardHeader label="Consolidated summary" title="Creator outreach summary" />
          {summaries.length === 0 ? (
            <p className="text-sm text-muted">Sent automatically once all {c.total} invitations are CONFIRMED, DECLINED, NO_RESPONSE or ESCALATED. {c.open} still in progress.</p>
          ) : (
            <div className="space-y-4">
              {summaries.map((s) => (
                <div key={s.manager_email}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                    <span>To {s.manager_email}</span>
                    {s.sent_at ? <Badge tone="green">Sent {fmtDateTime(s.sent_at, tz)}</Badge> : <Badge tone="amber">Queued</Badge>}
                  </div>
                  <pre className="overflow-x-auto rounded-xl border border-line bg-bg/70 p-4 font-mono text-[13px] leading-6 text-lime" data-testid="summary-lines">{(s.lines as string[]).join("\n")}</pre>
                  <div className="mt-2 flex gap-2"><CopyButton text={(s.lines as string[]).join("\n")} /><Button asChild size="sm"><a href={`/api/reports/${id}?format=txt`}><Download /> .txt</a></Button><Button asChild size="sm"><a href={`/api/reports/${id}?format=csv`}><Download /> CSV</a></Button></div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card>
          <CardHeader label="Activity" title="Campaign timeline" action={<Link href="/activity" className="gl-link text-xs">All activity</Link>} />
          <div className="max-h-[560px] overflow-y-auto pr-1"><Timeline events={events} tz={tz} /></div>
        </Card>
      </div>
    </div>
  );
}
