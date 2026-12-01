import Link from "next/link";
import type { EventRow } from "@/server/queries";
import { fmtDateTime, humanize } from "@/lib/utils";

const LABELS: Record<string, string> = {
  VALIDATION_PASSED: "Workbook validated",
  VALIDATION_FAILED: "Workbook rejected",
  CAMPAIGN_LAUNCHED: "Campaign launched",
  INVITATION_CREATED: "Invitation created at standard fee",
  EMAIL_SENT: "Email sent",
  EMAIL_FAILED: "Email failed",
  EMAIL_BLOCKED: "Email blocked by guard",
  EMAIL_SUPPRESSED: "Email suppressed (opt-out)",
  EMAIL_CANCELLED: "Email cancelled (superseded)",
  EMAIL_RETRY_REQUESTED: "Email retry requested",
  REPLY_RECEIVED: "Creator replied",
  SIMULATED_REPLY: "Simulated reply injected (demo)",
  REPLY_RECORDED: "Reply recorded (no action)",
  DECISION: "Rules decision applied",
  MANAGER_DECISION_APPLIED: "Manager decision applied",
  STATUS: "Status changed",
  SUPPRESSION_ADDED: "Opt-out recorded",
  UNROUTED_REPLY: "Unrouted reply quarantined",
  ALL_INVITATIONS_FINAL: "All invitations accounted for",
  SUMMARY_QUEUED: "Summary queued",
  CAMPAIGN_COMPLETED: "Summary delivered — campaign complete",
  DEMO_FAST_FORWARD: "Demo: timers fast-forwarded",
  JOB_FAILED: "Scheduled action failed",
  EMAIL_BOUNCED: "Email bounced",
  WEBHOOK_FAILED: "Webhook processing failed",
};

function dotColor(e: EventRow) {
  if (/FAILED|BLOCKED|BOUNCED/.test(e.type)) return "bg-danger";
  if (e.toStatus === "CONFIRMED") return "bg-lime";
  if (e.toStatus === "ESCALATION_PENDING" || e.toStatus === "ESCALATED" || e.type.startsWith("MANAGER")) return "bg-amber";
  if (e.toStatus === "DECLINED" || e.toStatus === "NO_RESPONSE") return "bg-muted";
  return "bg-accent";
}

export function Timeline({ events, showInvite = true, tz }: { events: EventRow[]; showInvite?: boolean; tz?: string }) {
  if (!events.length) return <p className="text-sm text-muted">No activity yet.</p>;
  return (
    <ol className="relative space-y-4 border-l border-line pl-5">
      {events.map((e) => {
        const explanation = typeof e.details.explanation === "string" ? e.details.explanation : null;
        const kind = typeof e.details.kind === "string" ? humanize(e.details.kind) : null;
        return (
          <li key={e.id} className="relative">
            <span className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-bg ${dotColor(e)}`} />
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-sm font-medium text-fg">{LABELS[e.type] ?? humanize(e.type)}{kind ? ` · ${kind}` : ""}</span>
              {showInvite && e.inviteCode && e.invitationId && (
                <Link href={`/invitations/${e.invitationId}`} className="gl-link font-mono text-xs">{e.inviteCode}</Link>
              )}
              {e.fromStatus !== e.toStatus && e.toStatus && (
                <span className="font-mono text-[11px] text-muted">{e.fromStatus ? `${e.fromStatus} → ` : ""}{e.toStatus}</span>
              )}
              {e.ruleId && <span className="rounded border border-line px-1.5 font-mono text-[10px] text-accent">{e.ruleId}</span>}
              <span className="ml-auto text-[11px] text-muted">{fmtDateTime(e.at, tz)} · {e.actor}</span>
            </div>
            {explanation && <p className="mt-1 text-xs leading-relaxed text-muted">{explanation}</p>}
            {typeof e.details.reason === "string" && <p className="mt-1 text-xs text-danger/90">{e.details.reason}</p>}
          </li>
        );
      })}
    </ol>
  );
}
