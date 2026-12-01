import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowDownLeft, ArrowUpRight, Bot, FlaskConical } from "lucide-react";
import { getDeps } from "@/server/deps";
import { getCampaign, listEscalations, listEvents, listMessages, listOutbox } from "@/server/queries";
import { loadInvitation } from "@/server/workflow/records";
import { SCENARIOS } from "@/server/demo/simulator";
import { isFinal } from "@/server/domain/types";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/app/page-header";
import { ModeBadge, StatusBadge } from "@/components/app/status-badge";
import { Timeline } from "@/components/app/timeline";
import { SimulatorPanel } from "@/components/app/simulator-panel";
import { LiveRefresher } from "@/components/app/live-refresher";
import { EscalateButton, RetryEmailButton } from "@/components/app/small-forms";
import { fmtDate, fmtDateTime, fmtFee, humanize } from "@/lib/utils";

export const metadata = { title: "Invitation" };

function Fact({ label, value, accent }: { label: string; value: React.ReactNode; accent?: boolean }) {
  return (
    <div className="rounded-xl border border-line bg-bg/40 p-3">
      <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted">{label}</div>
      <div className={`gl-num mt-1 text-sm ${accent ? "text-lime" : ""}`}>{value}</div>
    </div>
  );
}

export default async function InvitationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const deps = await getDeps();
  const inv = await loadInvitation(deps.db, id);
  if (!inv) notFound();
  const [campaign, messages, events, outbox, escalations] = await Promise.all([
    getCampaign(deps, inv.campaignId),
    listMessages(deps, id),
    listEvents(deps, { invitationId: id, limit: 200 }),
    listOutbox(deps, { invitationId: id }),
    listEscalations(deps, { invitationId: id }),
  ]);
  const cur = campaign?.currency ?? null;
  const tz = campaign?.timezone ?? "Asia/Kolkata";
  const ruleEvents = events.filter((e) => e.ruleId);
  return (
    <div className="space-y-8">
      {!isFinal(inv.status) && <LiveRefresher campaignId={inv.campaignId} />}
      <PageHeader
        label={<Link href={`/campaigns/${inv.campaignId}`} className="hover:underline">{campaign?.name ?? "Campaign"}</Link>}
        title={<span className="font-mono">{inv.inviteCode}</span>}
        description={<span className="flex flex-wrap items-center gap-2"><StatusBadge status={inv.status} />{campaign && <ModeBadge mode={campaign.mode} />}<span>{inv.creatorName} · {inv.creatorEmail}</span>{inv.finalReason && <Badge>{humanize(inv.finalReason)}</Badge>}</span>}
        actions={inv.hasDispatchError && !isFinal(inv.status) && inv.status !== "ESCALATION_PENDING" ? <EscalateButton invitationId={inv.id} /> : null}
      />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
        <Fact label="Standard fee" value={fmtFee(inv.standardFee, cur)} />
        <Fact label="Approved max" value={fmtFee(inv.maxFee, cur)} />
        <Fact label="Current offer" value={fmtFee(inv.offeredFee, cur)} />
        <Fact label="Last requested" value={fmtFee(inv.requestedFee, cur)} />
        <Fact label="Agreed" value={fmtFee(inv.agreedFee, cur)} accent />
        <Fact label="Max counter used" value={inv.maxCounterUsed ? "Yes (1/1)" : "No (0/1)"} />
        <Fact label="Clarifications" value={`${inv.clarificationCount}/1`} />
        <Fact label="Reminders" value={`${inv.reminderCount}/1`} />
      </div>
      <div className="grid gap-2 text-sm text-muted sm:grid-cols-3">
        <div><span className="gl-label mr-2">Deliverables</span>{inv.deliverables}</div>
        <div><span className="gl-label mr-2">Post by</span>{fmtDate(inv.postDeadline)}</div>
        <div><span className="gl-label mr-2">Manager</span>{inv.managerEmail}</div>
      </div>
      {inv.approvedTerms && <p className="rounded-xl border border-amber/40 bg-amber/5 px-4 py-3 text-sm text-amber">Manager-approved terms: {inv.approvedTerms}</p>}
      {inv.lastError && <p className="rounded-xl border border-danger/40 bg-danger/5 px-4 py-3 text-sm text-danger">{inv.lastError}</p>}

      <div className="grid gap-3 xl:grid-cols-[1.35fr_1fr]">
        <Card>
          <CardHeader label="Conversation" title="Email thread" />
          {messages.length === 0 ? <p className="text-sm text-muted">{isFinal(inv.status) ? "No email was sent to this creator." : "No email has been sent yet — it is queued for dispatch."}</p> : (
            <ol className="space-y-4">
              {messages.map((m) => {
                const out = m.direction === "OUTBOUND";
                const o = m.classification?.output as Record<string, unknown> | null;
                return (
                  <li key={m.id} className={`rounded-2xl border p-4 ${out ? "border-line bg-bg/40" : "border-accent/30 bg-accent/[0.04]"}`}>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                      {out ? <ArrowUpRight className="h-4 w-4 text-accent" /> : <ArrowDownLeft className="h-4 w-4 text-lime" />}
                      <span className="font-medium text-fg">{out ? "Glowleaf → " + m.to : m.from + " → Glowleaf"}</span>
                      <Badge>{humanize(m.kind)}</Badge>
                      {m.simulated && <Badge tone="info"><FlaskConical className="h-3 w-3" /> Simulated</Badge>}
                      <span className="ml-auto">{fmtDateTime(m.at, tz)}</span>
                    </div>
                    <div className="mt-2 text-sm font-medium">{m.subject}</div>
                    <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-[13px] font-light leading-relaxed text-fg/90">{m.body}</pre>
                    {!out && m.classification && (
                      <div className="mt-3 rounded-xl border border-line bg-surface p-3 text-xs">
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <Bot className="h-4 w-4 text-accent" />
                          <span className="gl-label">AI interpretation · {m.classification.provider === "mock" ? "mock classifier (no Gemini key)" : m.classification.provider === "deterministic" ? "deterministic opt-out detector" : `Gemini ${m.classification.model ?? ""}`}</span>
                          {m.processResult && <span className="rounded border border-line px-1.5 font-mono text-[10px] text-accent">→ {m.processResult}</span>}
                        </div>
                        {m.classification.ok && o && "primary_intent" in o ? (
                          <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                            <div>Intent: <b className="font-medium text-fg">{String(o.primary_intent)}</b>{(o.additional_intents as string[])?.length ? ` (+${(o.additional_intents as string[]).join(", ")})` : ""}</div>
                            <div>Confidence: <b className="font-medium text-fg">{Number(o.confidence).toFixed(2)}</b></div>
                            <div>Explicit yes: {String(o.explicit_acceptance)} · fee commitment: {String(o.explicit_fee_commitment)}</div>
                            <div>Requested fee: {o.requested_fee === null ? "none" : String(o.requested_fee)}</div>
                            <div>Exclusivity: {String(o.requests_exclusivity)} · paid ads: {String(o.requests_paid_ad_usage)}</div>
                            <div>Decline: {String(o.is_declining)} · opt-out: {String(o.is_opt_out)}</div>
                            {(o.other_material_requests as string[])?.length ? <div className="sm:col-span-2">Other terms: {(o.other_material_requests as string[]).join("; ")}</div> : null}
                            <div className="text-muted sm:col-span-2">{String(o.summary)}</div>
                            {(o._sanitiser_notes as string[])?.length ? <div className="text-amber sm:col-span-2">Guard: {(o._sanitiser_notes as string[]).join(" ")}</div> : null}
                          </div>
                        ) : m.classification.ok ? <div className="text-muted">Opt-out phrase detected deterministically; the model was not called.</div> : <div className="text-danger">Interpretation failed: {m.classification.error}. No commitment was made.</div>}
                      </div>
                    )}
                    {!out && m.routingStatus && m.routingStatus !== "ROUTED" && <div className="mt-2 text-xs text-danger">{m.routingStatus}: {m.routingNote}</div>}
                  </li>
                );
              })}
            </ol>
          )}
          {campaign?.mode === "DEMO" && !isFinal(inv.status) && inv.status !== "INVITED" && (
            <div className="mt-6 border-t border-line pt-5">
              <div className="gl-label mb-3 text-info">Demo · reply as {inv.creatorName}</div>
              <SimulatorPanel targets={[]} fixedInvitationId={inv.id} scenarios={SCENARIOS.map((s) => ({ id: s.id, label: s.label }))} />
            </div>
          )}
        </Card>
        <div className="space-y-3">
          <Card>
            <CardHeader label="Rules applied" title="Deterministic decisions" />
            {ruleEvents.length ? (
              <ol className="space-y-3">
                {ruleEvents.map((e) => (
                  <li key={e.id} className="text-sm">
                    <div className="flex flex-wrap items-center gap-2"><span className="rounded border border-line px-1.5 font-mono text-[10px] text-accent">{e.ruleId}</span><span className="font-mono text-[11px] text-muted">{e.fromStatus ?? "—"} → {e.toStatus}</span><span className="ml-auto text-[11px] text-muted">{fmtDateTime(e.at, tz)}</span></div>
                    {typeof e.details.explanation === "string" && <p className="mt-1 text-xs leading-relaxed text-muted">{e.details.explanation}</p>}
                  </li>
                ))}
              </ol>
            ) : <p className="text-sm text-muted">No decisions yet.</p>}
          </Card>
          {escalations.length > 0 && (
            <Card className="border-amber/40">
              <CardHeader label="Escalations" title="Manager review" action={<Link href="/escalations" className="gl-link text-xs">Open escalation centre</Link>} />
              {escalations.map((e) => (
                <div key={e.id} className="mb-3 text-sm last:mb-0">
                  <div className="flex items-center gap-2"><Badge tone={e.status === "PENDING" ? "amber" : "green"}>{e.status}</Badge><span className="text-xs text-muted">{e.reasons.join(", ")}</span></div>
                  {e.decision && <p className="mt-1 text-xs text-muted">{humanize(e.decision.decision)} by {e.decision.decidedBy}{e.decision.fee !== null ? ` at ${fmtFee(e.decision.fee, cur)}` : ""}{e.decision.approvedTerms ? ` — “${e.decision.approvedTerms}”` : ""}</p>}
                </div>
              ))}
            </Card>
          )}
          <Card>
            <CardHeader label="Outbox" title="Dispatch log" />
            <ul className="space-y-2 text-xs">
              {outbox.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center gap-2">
                  <Badge tone={o.status === "SENT" ? "green" : o.status === "FAILED" || o.status === "BLOCKED" ? "red" : o.status === "PENDING" || o.status === "SENDING" ? "info" : "neutral"}>{o.status}</Badge>
                  <span>{humanize(o.kind)} → {o.audience.toLowerCase()}</span>
                  {o.feeAmount !== null && <span className="gl-num text-muted">fee {fmtFee(o.feeAmount, cur)}</span>}
                  {o.deliveryStatus && <span className="text-muted">({o.deliveryStatus})</span>}
                  <span className="ml-auto text-muted">{fmtDateTime(o.sentAt ?? o.createdAt, tz)}</span>
                  {(o.status === "FAILED" || o.status === "BLOCKED") && <div className="w-full"><p className="mb-1 text-danger">{o.lastError}</p><RetryEmailButton outboxId={o.id} /></div>}
                </li>
              ))}
            </ul>
          </Card>
          <Card>
            <CardHeader label="Audit" title="Full history" />
            <div className="max-h-[420px] overflow-y-auto pr-1"><Timeline events={events} showInvite={false} tz={tz} /></div>
          </Card>
        </div>
      </div>
    </div>
  );
}
