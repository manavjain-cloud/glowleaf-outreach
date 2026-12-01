import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { getDeps } from "@/server/deps";
import { listEscalations, listUnrouted } from "@/server/queries";
import { ESCALATION_REASON_LABEL, type EscalationReason } from "@/server/domain/types";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { ModeBadge, StatusBadge } from "@/components/app/status-badge";
import { DecisionForm } from "@/components/app/decision-form";
import { NoteForm } from "@/components/app/note-form";
import { fmtDateTime, fmtFee, humanize } from "@/lib/utils";

export const metadata = { title: "Escalations" };

export default async function EscalationsPage({ searchParams }: { searchParams: Promise<{ focus?: string }> }) {
  const deps = await getDeps();
  const { focus } = await searchParams;
  const [all, unrouted] = await Promise.all([listEscalations(deps), listUnrouted(deps)]);
  const pending = all.filter((e) => e.status === "PENDING");
  const resolved = all.filter((e) => e.status === "RESOLVED");
  return (
    <div className="space-y-10">
      <PageHeader label="Human review gate" title="Escalations" description="Only decisions outside the agent's authority reach you: exclusivity, paid-ad usage, other uncovered terms, fees below standard, and replies the AI could not read safely. Routine fees within the approved maximum never need you." />

      <section>
        <div className="mb-4 flex items-center gap-3"><ShieldAlert className="h-5 w-5 text-amber" /><h2 className="gl-heading text-xl">Awaiting your decision ({pending.length})</h2></div>
        {pending.length === 0 ? <EmptyState title="Nothing needs you right now">New escalations also arrive by email with the invitation ID in the subject.</EmptyState> : (
          <div className="space-y-4">
            {pending.map((e) => (
              <Card key={e.id} id={e.id} className={`border-amber/40 bg-[linear-gradient(180deg,rgba(214,168,92,0.06),transparent_40%)] ${focus === e.id ? "ring-2 ring-amber/60" : ""}`}>
                <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/invitations/${e.invitationId}`} className="gl-link font-mono text-sm">{e.inviteCode}</Link>
                      <StatusBadge status={e.invitationStatus} /><ModeBadge mode={e.campaignMode} />
                      <span className="text-xs text-muted">{fmtDateTime(e.createdAt)}{e.notifiedAt ? ` · manager emailed ${fmtDateTime(e.notifiedAt)}` : " · email pending"}</span>
                    </div>
                    <h3 className="gl-heading mt-3 text-xl">{e.creatorName}</h3>
                    <div className="text-sm text-muted">{e.creatorEmail} · {e.campaignName}</div>
                    <div className="mt-4 flex flex-wrap gap-1.5">{e.reasons.map((r) => <Badge key={r} tone="amber">{ESCALATION_REASON_LABEL[r as EscalationReason] ?? humanize(r)}</Badge>)}</div>
                    <div className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                      <div><div className="text-[11px] text-muted">Standard</div><div className="gl-num">{fmtFee(e.standardFee)}</div></div>
                      <div><div className="text-[11px] text-muted">Approved max</div><div className="gl-num">{fmtFee(e.maxFee)}</div></div>
                      <div><div className="text-[11px] text-muted">Requested</div><div className="gl-num">{fmtFee(e.requestedFee)}</div></div>
                      <div><div className="text-[11px] text-muted">Creator said yes at</div><div className="gl-num">{fmtFee(e.creatorAcceptedFee)}</div></div>
                    </div>
                    <div className="gl-label mb-2 mt-5">Creator&apos;s exact words</div>
                    <blockquote className="whitespace-pre-wrap rounded-xl border border-line bg-bg/60 p-4 text-sm leading-relaxed">{e.creatorRequest || "—"}</blockquote>
                    {e.aiSummary && <p className="mt-2 text-xs text-muted">AI reading (advisory only): {e.aiSummary}</p>}
                    {e.notes.length > 0 && (
                      <ul className="mt-4 space-y-2">{e.notes.map((n, i) => <li key={i} className="rounded-lg border border-line px-3 py-2 text-xs"><span className="text-muted">{n.author} · {fmtDateTime(n.at)}:</span> <span className="whitespace-pre-wrap">{n.note}</span></li>)}</ul>
                    )}
                    <div className="mt-4"><NoteForm escalationId={e.id} /></div>
                  </div>
                  <div className="rounded-2xl border border-line bg-bg/40 p-5">
                    <div className="gl-label mb-4 text-amber">Your decision</div>
                    <DecisionForm escalationId={e.id} maxFee={e.maxFee} standardFee={e.standardFee} suggestedFee={Math.min(e.creatorAcceptedFee ?? e.offeredFee, e.maxFee)} currency={null} />
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {unrouted.length > 0 && (
        <Card>
          <CardHeader label="Quarantine" title={`Unrouted replies (${unrouted.length})`} />
          <p className="mb-4 text-sm text-muted">Inbound messages that could not be matched to an invitation by reply token or thread, or whose sender was not the invited creator. The agent never acts on these.</p>
          <ul className="divide-y divide-line">
            {unrouted.map((u) => (
              <li key={u.id} className="py-3 text-sm">
                <div className="flex flex-wrap items-center gap-2"><Badge tone="red">{u.routing_status}</Badge><span>{u.from_email}</span><span className="text-xs text-muted">{fmtDateTime(u.created_at)}</span></div>
                <div className="mt-1 font-medium">{u.subject}</div>
                <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-muted">{u.body_text}</p>
                <p className="mt-1 text-xs text-danger/80">{u.routing_note}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <CardHeader label="History" title={`Resolved (${resolved.length})`} />
        {resolved.length === 0 ? <p className="text-sm text-muted">No resolved escalations yet.</p> : (
          <ul className="divide-y divide-line">
            {resolved.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm">
                <Link href={`/invitations/${e.invitationId}`} className="gl-link font-mono text-xs">{e.inviteCode}</Link>
                <span>{e.creatorName}</span>
                <span className="text-xs text-muted">{e.reasons.map((r) => ESCALATION_REASON_LABEL[r as EscalationReason] ?? r).join(", ")}</span>
                {e.decision ? (
                  <span className="text-xs">{humanize(e.decision.decision)}{e.decision.fee !== null ? ` at ${fmtFee(e.decision.fee)}` : ""}{e.decision.approvedTerms ? ` — “${e.decision.approvedTerms}”` : ""} · {e.decision.decidedBy} · {e.decision.previousStatus} → {e.decision.newStatus}</span>
                ) : <span className="text-xs text-muted">Closed without a decision (creator opted out or invitation closed)</span>}
                <span className="ml-auto text-xs text-muted">{fmtDateTime(e.resolvedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
