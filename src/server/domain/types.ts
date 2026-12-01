/** Shared domain vocabulary. Pure TypeScript: safe to import from anywhere (no server-only deps). */

export const FINAL_STATUSES = ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"] as const;
export type FinalStatus = (typeof FINAL_STATUSES)[number];

export const INVITATION_STATUSES = [
  "INVITED", // initial email queued
  "AWAITING_REPLY", // initial email sent, waiting
  "NEGOTIATING", // counteroffer / manager follow-up sent, waiting
  "AWAITING_CLARIFICATION", // the single clarification sent, waiting
  "REMINDER_SENT", // the single reminder sent, waiting
  "ESCALATION_PENDING", // escalation created, manager email not yet delivered
  "ESCALATED",
  "CONFIRMED",
  "DECLINED",
  "NO_RESPONSE",
] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];

/** States in which the system is waiting for the creator (silence timers apply). */
export const WAITING_STATUSES: readonly InvitationStatus[] = [
  "INVITED",
  "AWAITING_REPLY",
  "NEGOTIATING",
  "AWAITING_CLARIFICATION",
  "REMINDER_SENT",
];

export function isFinal(status: InvitationStatus): status is FinalStatus {
  return (FINAL_STATUSES as readonly string[]).includes(status);
}
export function isWaiting(status: InvitationStatus): boolean {
  return WAITING_STATUSES.includes(status);
}

export type CampaignMode = "DEMO" | "LIVE";
export type LowerFeePolicy = "ESCALATE" | "ACCEPT_REQUESTED";
export type EscalationSubjectPolicy = "ID_FIRST" | "PDF_LITERAL";

export const ESCALATION_REASONS = [
  "EXCLUSIVITY", // PDF trigger
  "PAID_AD_USAGE", // PDF trigger
  "OTHER_MATERIAL_TERM", // defensive extension (DECISIONS D-B3)
  "LOWER_FEE_POLICY", // fee below standard while policy = ESCALATE (D-B4)
  "AI_UNREADABLE", // model unavailable / invalid output after retries
  "DELIVERY_FAILED", // hard bounce
  "MANUAL", // manager escalated for manual handling
] as const;
export type EscalationReason = (typeof ESCALATION_REASONS)[number];

export const ESCALATION_REASON_LABEL: Record<EscalationReason, string> = {
  EXCLUSIVITY: "Exclusivity requested",
  PAID_AD_USAGE: "Paid-ad content usage requested",
  OTHER_MATERIAL_TERM: "Other material term (defensive extension)",
  LOWER_FEE_POLICY: "Fee below standard — policy requires manager",
  AI_UNREADABLE: "Reply could not be interpreted safely",
  DELIVERY_FAILED: "Email delivery failed",
  MANUAL: "Escalated for manual handling",
};

export type EmailKind =
  | "INVITE"
  | "REMINDER"
  | "CLARIFICATION"
  | "CLARIFY_FEE"
  | "COUNTER_MAX"
  | "CONFIRMATION"
  | "DECLINE_ABOVE_MAX"
  | "DECLINE_CLOSE"
  | "HOLDING"
  | "MANAGER_FOLLOWUP"
  | "ESCALATION"
  | "SUMMARY"
  | "VALIDATION_FAILED"
  | "CREATOR_REPLY";

export const STATUS_LABEL: Record<InvitationStatus, string> = {
  INVITED: "Invite queued",
  AWAITING_REPLY: "Awaiting reply",
  NEGOTIATING: "Negotiating",
  AWAITING_CLARIFICATION: "Awaiting clarification",
  REMINDER_SENT: "Reminder sent",
  ESCALATION_PENDING: "Escalating",
  ESCALATED: "Escalated",
  CONFIRMED: "Confirmed",
  DECLINED: "Declined",
  NO_RESPONSE: "No response",
};
