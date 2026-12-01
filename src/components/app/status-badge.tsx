import { Badge } from "@/components/ui/badge";
import { STATUS_LABEL, type InvitationStatus } from "@/server/domain/types";

const TONE: Record<InvitationStatus, "neutral" | "green" | "leaf" | "amber" | "red" | "info"> = {
  INVITED: "neutral",
  AWAITING_REPLY: "info",
  NEGOTIATING: "leaf",
  AWAITING_CLARIFICATION: "leaf",
  REMINDER_SENT: "info",
  ESCALATION_PENDING: "amber",
  ESCALATED: "amber",
  CONFIRMED: "green",
  DECLINED: "red",
  NO_RESPONSE: "neutral",
};

export function StatusBadge({ status }: { status: InvitationStatus }) {
  return <Badge tone={TONE[status]}>{STATUS_LABEL[status]}</Badge>;
}

export function ModeBadge({ mode }: { mode: "DEMO" | "LIVE" }) {
  return mode === "LIVE" ? <Badge tone="red">Live</Badge> : <Badge tone="info">Demo · simulated</Badge>;
}
