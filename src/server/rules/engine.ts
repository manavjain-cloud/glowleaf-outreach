/**
 * Deterministic negotiation rules engine — the only component with financial authority.
 *
 * Gemini interprets; this module decides. Every function here is pure: it receives the invitation's
 * current negotiation state plus a validated interpretation, and returns a Decision describing the
 * state change and at most one email. The caller persists the decision in a transaction after
 * `assertDecisionSafe` has re-checked every invariant. See DECISIONS.md §1 for the rule table.
 */
import type { Classification } from "../ai/schema";
import {
  isFinal,
  isWaiting,
  type EscalationReason,
  type InvitationStatus,
  type LowerFeePolicy,
} from "../domain/types";

export interface NegotiationState {
  status: InvitationStatus;
  standardFee: number;
  maxFee: number;
  /** The fee currently on the table from Glowleaf (starts at standard_fee). */
  offeredFee: number;
  maxCounterUsed: boolean;
  clarificationCount: number;
  reminderCount: number;
}

export interface EngineSettings {
  lowerFeePolicy: LowerFeePolicy;
  /** Interpretations below this confidence are treated as unclear (never as acceptance). */
  confidenceThreshold: number;
}

export type CreatorTemplate =
  | "REMINDER"
  | "CLARIFICATION"
  | "CLARIFY_FEE"
  | "COUNTER_MAX"
  | "CONFIRMATION"
  | "DECLINE_ABOVE_MAX"
  | "DECLINE_CLOSE"
  | "HOLDING"
  | "MANAGER_APPROVED_ASK"
  | "MANAGER_REJECTED_ASK"
  | "MANAGER_ALTERNATIVE_ASK";

export interface PlannedEmail {
  template: CreatorTemplate;
  /** Fee quoted in the email, if any. Always ≤ max_fee (asserted, and enforced again by a DB trigger). */
  fee: number | null;
  expectsReply: boolean;
  question?: string | null;
  terms?: string | null;
}

export type DecisionAction =
  | "CONFIRM"
  | "COUNTER"
  | "CLARIFY"
  | "DECLINE"
  | "ESCALATE"
  | "OPT_OUT"
  | "RECORD_ONLY"
  | "REMIND"
  | "NO_RESPONSE"
  | "RESUME";

export interface DecisionPatch {
  offeredFee?: number;
  agreedFee?: number;
  requestedFee?: number | null;
  maxCounterUsed?: boolean;
  clarificationCount?: number;
  reminderCount?: number;
  approvedTerms?: string | null;
  negotiationRoundsDelta?: number;
}

export interface Decision {
  ruleId: string;
  action: DecisionAction;
  explanation: string;
  nextStatus: InvitationStatus;
  finalReason: string | null;
  patch: DecisionPatch;
  email: PlannedEmail | null;
  escalation: { reasons: EscalationReason[]; requestedFee: number | null; creatorAcceptedFee: number | null } | null;
  /** Add the creator's address to the global suppression list. */
  suppress: boolean;
}

export class RuleViolation extends Error {
  constructor(message: string) {
    super(`RULE_VIOLATION: ${message}`);
    this.name = "RuleViolation";
  }
}

// ---------------------------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------------------------

const REPLY_TARGETS: InvitationStatus[] = [
  "NEGOTIATING",
  "AWAITING_CLARIFICATION",
  "ESCALATION_PENDING",
  "CONFIRMED",
  "DECLINED",
];

export const ALLOWED_TRANSITIONS: Record<InvitationStatus, readonly InvitationStatus[]> = {
  INVITED: ["AWAITING_REPLY", ...REPLY_TARGETS, "NO_RESPONSE"],
  AWAITING_REPLY: [...REPLY_TARGETS, "REMINDER_SENT", "NO_RESPONSE"],
  NEGOTIATING: [...REPLY_TARGETS, "REMINDER_SENT", "NO_RESPONSE"],
  AWAITING_CLARIFICATION: [...REPLY_TARGETS, "REMINDER_SENT", "NO_RESPONSE"],
  REMINDER_SENT: [...REPLY_TARGETS, "NO_RESPONSE"],
  ESCALATION_PENDING: ["ESCALATED", "NEGOTIATING", "CONFIRMED", "DECLINED"],
  ESCALATED: ["NEGOTIATING", "CONFIRMED", "DECLINED"],
  CONFIRMED: [],
  DECLINED: [],
  NO_RESPONSE: [],
};

export function canTransition(from: InvitationStatus, to: InvitationStatus): boolean {
  return from === to || ALLOWED_TRANSITIONS[from].includes(to);
}

// ---------------------------------------------------------------------------------------------
// Creator replies
// ---------------------------------------------------------------------------------------------

export interface ReplyInput {
  /** Validated + sanitised interpretation, or null when the model failed after retries. */
  classification: Classification | null;
  aiFailed: boolean;
  /** Result of the deterministic keyword detector (independent of the model). */
  deterministicOptOut: boolean;
}

function base(state: NegotiationState, d: Partial<Decision> & Pick<Decision, "ruleId" | "action" | "explanation">): Decision {
  return {
    nextStatus: state.status,
    finalReason: null,
    patch: {},
    email: null,
    escalation: null,
    suppress: false,
    ...d,
  };
}

export function decideReply(state: NegotiationState, input: ReplyInput, settings: EngineSettings): Decision {
  const c = input.classification;

  // Rule 1 — opt-out has the highest communication priority, even over an acceptance in the same email.
  const optOut = input.deterministicOptOut || !!c?.is_opt_out || c?.primary_intent === "OPT_OUT";
  if (optOut) {
    // A closed deal keeps its status; an escalation still waiting on the manager is closed (no one may email them).
    if (isFinal(state.status) && state.status !== "ESCALATED") {
      return base(state, {
        ruleId: "R1_OPT_OUT_AFTER_FINAL",
        action: "RECORD_ONLY",
        explanation: "Creator asked not to be emailed again. Suppression recorded; final status kept.",
        suppress: true,
      });
    }
    return base(state, {
      ruleId: "R1_OPT_OUT",
      action: "OPT_OUT",
      explanation: "Creator asked not to be emailed again: globally suppressed, no further email, closed as DECLINED (opt-out).",
      nextStatus: "DECLINED",
      finalReason: "OPT_OUT",
      suppress: true,
    });
  }

  // Rule 2 — terminal invitations never restart; escalations wait for the manager.
  if (isFinal(state.status) || state.status === "ESCALATION_PENDING") {
    return base(state, {
      ruleId: state.status === "ESCALATED" || state.status === "ESCALATION_PENDING" ? "R2_AWAITING_MANAGER" : "R2_ALREADY_FINAL",
      action: "RECORD_ONLY",
      explanation:
        state.status === "ESCALATED" || state.status === "ESCALATION_PENDING"
          ? "Invitation is with the manager. Reply recorded and attached to the escalation; no automatic response."
          : `Invitation is already ${state.status}. Reply recorded; no automatic action.`,
    });
  }

  // Rule 0 — interpretation unavailable: never guess, hand to a human.
  if (input.aiFailed || !c) {
    return escalate(state, ["AI_UNREADABLE"], null, null, "R0_AI_UNREADABLE",
      "The reply could not be interpreted safely after retries. No commitment made; manager decides.");
  }

  // Rule 5 — exclusivity / paid-ad usage / other material terms are the manager's call.
  const reasons: EscalationReason[] = [];
  if (c.requests_exclusivity) reasons.push("EXCLUSIVITY");
  if (c.requests_paid_ad_usage) reasons.push("PAID_AD_USAGE");
  if (c.other_material_requests.length > 0) reasons.push("OTHER_MATERIAL_TERM");
  if (reasons.length > 0) {
    const accepted = creatorAcceptedFee(state, c);
    return escalate(state, reasons, c.requested_fee, accepted, "R5_SPECIAL_TERMS",
      `Creator requested ${reasons.join(", ").toLowerCase().replace(/_/g, " ")}. Neither agreed nor refused; manager decides.`);
  }

  const lowConfidence = c.confidence < settings.confidenceThreshold;
  if (lowConfidence) {
    return clarifyOrDecline(state, c.question, `Interpretation confidence ${c.confidence.toFixed(2)} is below ${settings.confidenceThreshold}: treated as unclear.`);
  }

  const declining = c.is_declining || c.primary_intent === "DECLINE";
  if (declining && !c.explicit_acceptance) {
    return base(state, {
      ruleId: "R4_CREATOR_DECLINED",
      action: "DECLINE",
      explanation: "Creator declined the collaboration.",
      nextStatus: "DECLINED",
      finalReason: "CREATOR_DECLINED",
      email: { template: "DECLINE_CLOSE", fee: null, expectsReply: false },
    });
  }
  if (declining && c.explicit_acceptance) {
    return clarifyOrDecline(state, null, "Reply both accepts and declines: treated as unclear.");
  }

  const fee = c.requested_fee;
  if (fee !== null && fee !== state.offeredFee) {
    // Rule 3/4 — above the approved maximum.
    if (fee > state.maxFee) {
      if (!state.maxCounterUsed) {
        return base(state, {
          ruleId: "R3_COUNTER_AT_MAX",
          action: "COUNTER",
          explanation: `Requested ${fee} exceeds the approved maximum. One counteroffer at the maximum (${state.maxFee}).`,
          nextStatus: "NEGOTIATING",
          patch: { offeredFee: state.maxFee, maxCounterUsed: true, requestedFee: fee, negotiationRoundsDelta: 1 },
          email: { template: "COUNTER_MAX", fee: state.maxFee, expectsReply: true },
        });
      }
      return base(state, {
        ruleId: "R4_ABOVE_MAX_AFTER_COUNTER",
        action: "DECLINE",
        explanation: `Creator still wants ${fee} after the one counteroffer at the maximum. Polite no.`,
        nextStatus: "DECLINED",
        finalReason: "ABOVE_MAX",
        patch: { requestedFee: fee },
        email: { template: "DECLINE_ABOVE_MAX", fee: null, expectsReply: false },
      });
    }
    // Rule 10 — lower than standard: unspecified by the brief; policy-controlled.
    if (fee < state.standardFee && settings.lowerFeePolicy === "ESCALATE") {
      return escalate(state, ["LOWER_FEE_POLICY"], fee, c.explicit_fee_commitment ? fee : null, "R10_LOWER_FEE_ESCALATE",
        `Creator proposed ${fee}, below the standard fee ${state.standardFee}. Lower-fee policy is unset/escalate: manager decides.`);
    }
    // Rule 2 — within the approved range: agree only to an explicit yes at that exact fee.
    if (c.explicit_fee_commitment) {
      return confirm(state, fee, "R2_CONFIRM_REQUESTED_WITHIN_MAX",
        `Creator explicitly committed to ${fee}, which is within the approved maximum.`);
    }
    return clarifyFee(state, fee);
  }

  // No new fee on the table: a clear yes accepts the current offer.
  if (c.explicit_acceptance || (fee === state.offeredFee && c.explicit_fee_commitment)) {
    return confirm(state, state.offeredFee, "R4_CONFIRM_CURRENT_OFFER",
      `Creator clearly accepted the current offer of ${state.offeredFee}.`);
  }

  // Rule 7 — unclear, a question, or interest without a yes.
  return clarifyOrDecline(state, c.question, "Reply does not clearly accept a specific fee.");
}

function creatorAcceptedFee(state: NegotiationState, c: Classification): number | null {
  if (c.explicit_fee_commitment && c.requested_fee !== null && c.requested_fee <= state.maxFee) return c.requested_fee;
  if (c.explicit_acceptance && (c.requested_fee === null || c.requested_fee === state.offeredFee)) return state.offeredFee;
  return null;
}

function confirm(state: NegotiationState, fee: number, ruleId: string, explanation: string): Decision {
  return base(state, {
    ruleId,
    action: "CONFIRM",
    explanation,
    nextStatus: "CONFIRMED",
    finalReason: "CREATOR_ACCEPTED",
    patch: { agreedFee: fee, offeredFee: fee, requestedFee: fee },
    email: { template: "CONFIRMATION", fee, expectsReply: false },
  });
}

function clarifyFee(state: NegotiationState, fee: number): Decision {
  if (state.clarificationCount === 0) {
    return base(state, {
      ruleId: "R7_CLARIFY_FEE",
      action: "CLARIFY",
      explanation: `Creator mentioned ${fee} (within the approved maximum) without clearly agreeing. Asking once for explicit confirmation.`,
      nextStatus: "AWAITING_CLARIFICATION",
      patch: { offeredFee: fee, requestedFee: fee, clarificationCount: 1, negotiationRoundsDelta: 1 },
      email: { template: "CLARIFY_FEE", fee, expectsReply: true },
    });
  }
  return stillUnclear(state, `Creator mentioned ${fee} but again without a clear yes after the one clarification.`);
}

function clarifyOrDecline(state: NegotiationState, question: string | null | undefined, why: string): Decision {
  if (state.clarificationCount === 0) {
    return base(state, {
      ruleId: "R7_CLARIFY",
      action: "CLARIFY",
      explanation: `${why} Asking once for clarification.`,
      nextStatus: "AWAITING_CLARIFICATION",
      patch: { clarificationCount: 1 },
      email: { template: "CLARIFICATION", fee: state.offeredFee, expectsReply: true, question: question ?? null },
    });
  }
  return stillUnclear(state, `${why} The one clarification was already used.`);
}

function stillUnclear(state: NegotiationState, why: string): Decision {
  return base(state, {
    ruleId: "R7_STILL_UNCLEAR",
    action: "DECLINE",
    explanation: `${why} Treated as a no.`,
    nextStatus: "DECLINED",
    finalReason: "STILL_UNCLEAR",
    email: { template: "DECLINE_CLOSE", fee: null, expectsReply: false },
  });
}

function escalate(
  state: NegotiationState,
  reasons: EscalationReason[],
  requestedFee: number | null,
  creatorAcceptedFee: number | null,
  ruleId: string,
  explanation: string,
): Decision {
  return base(state, {
    ruleId,
    action: "ESCALATE",
    explanation,
    nextStatus: "ESCALATION_PENDING",
    patch: requestedFee !== null ? { requestedFee } : {},
    email: { template: "HOLDING", fee: null, expectsReply: false },
    escalation: { reasons, requestedFee, creatorAcceptedFee },
  });
}

// ---------------------------------------------------------------------------------------------
// Silence (reminder → no response)
// ---------------------------------------------------------------------------------------------

export function decideSilence(state: NegotiationState): Decision | null {
  if (!isWaiting(state.status)) return null;
  if (state.reminderCount === 0) {
    return base(state, {
      ruleId: "R8_REMINDER",
      action: "REMIND",
      explanation: "No reply within the configured wait. Sending the one reminder.",
      nextStatus: "REMINDER_SENT",
      patch: { reminderCount: 1 },
      email: { template: "REMINDER", fee: state.offeredFee, expectsReply: true },
    });
  }
  return base(state, {
    ruleId: "R8_NO_RESPONSE",
    action: "NO_RESPONSE",
    explanation: "Still no reply after the one reminder. Closed as NO_RESPONSE; creator not contacted again.",
    nextStatus: "NO_RESPONSE",
    finalReason: "NO_REPLY_AFTER_REMINDER",
  });
}

// ---------------------------------------------------------------------------------------------
// Manager decisions on escalations
// ---------------------------------------------------------------------------------------------

export type ManagerDecisionType = "APPROVE_TERMS" | "REJECT_TERMS" | "ALTERNATIVE" | "DECLINE_COLLABORATION";

export interface ManagerDecisionInput {
  decision: ManagerDecisionType;
  fee: number | null;
  terms: string | null;
}

export class ManagerInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ManagerInputError";
  }
}

export function decideManager(
  state: NegotiationState,
  escalation: { creatorAcceptedFee: number | null },
  input: ManagerDecisionInput,
): Decision {
  if (state.status !== "ESCALATED" && state.status !== "ESCALATION_PENDING") {
    throw new ManagerInputError(`Invitation is ${state.status}; only escalated invitations accept a manager decision.`);
  }
  if (input.decision === "DECLINE_COLLABORATION") {
    return base(state, {
      ruleId: "M_DECLINE",
      action: "DECLINE",
      explanation: "Manager declined the collaboration.",
      nextStatus: "DECLINED",
      finalReason: "MANAGER_DECLINED",
      email: { template: "DECLINE_CLOSE", fee: null, expectsReply: false },
    });
  }
  const fee = input.fee;
  if (fee === null || !Number.isFinite(fee) || fee < 0) throw new ManagerInputError("Specify the exact fee to proceed at.");
  if (fee > state.maxFee) {
    throw new ManagerInputError(`Fee ${fee} exceeds the approved maximum ${state.maxFee}. The agent cannot exceed it.`);
  }
  const terms = input.terms?.trim() || null;
  if ((input.decision === "APPROVE_TERMS" || input.decision === "ALTERNATIVE") && !terms) {
    throw new ManagerInputError("Specify the exact terms being approved or proposed.");
  }

  if (input.decision === "APPROVE_TERMS" && escalation.creatorAcceptedFee !== null && escalation.creatorAcceptedFee === fee) {
    return base(state, {
      ruleId: "M_APPROVE_CONFIRM",
      action: "CONFIRM",
      explanation: `Manager approved the requested terms; creator had already said yes at ${fee}. Confirmed.`,
      nextStatus: "CONFIRMED",
      finalReason: "MANAGER_APPROVED",
      patch: { agreedFee: fee, offeredFee: fee, approvedTerms: terms },
      email: { template: "CONFIRMATION", fee, expectsReply: false, terms },
    });
  }
  const template =
    input.decision === "APPROVE_TERMS" ? "MANAGER_APPROVED_ASK" : input.decision === "ALTERNATIVE" ? "MANAGER_ALTERNATIVE_ASK" : "MANAGER_REJECTED_ASK";
  return base(state, {
    ruleId: `M_${input.decision}`,
    action: "RESUME",
    explanation: `Manager decision recorded (${input.decision}). Asking the creator for a clear yes at ${fee}.`,
    nextStatus: "NEGOTIATING",
    patch: {
      offeredFee: fee,
      approvedTerms: input.decision === "REJECT_TERMS" ? null : terms,
      negotiationRoundsDelta: 1,
    },
    email: { template, fee, expectsReply: true, terms: input.decision === "REJECT_TERMS" ? null : terms },
  });
}

// ---------------------------------------------------------------------------------------------
// Invariants — checked before anything is persisted or sent
// ---------------------------------------------------------------------------------------------

export function assertDecisionSafe(state: NegotiationState, d: Decision): void {
  const { patch } = d;
  if (!canTransition(state.status, d.nextStatus)) {
    throw new RuleViolation(`illegal transition ${state.status} → ${d.nextStatus}`);
  }
  if (isFinal(state.status) && d.nextStatus === state.status && d.email) {
    throw new RuleViolation("no email may be sent for a final invitation");
  }
  if (patch.offeredFee !== undefined && patch.offeredFee > state.maxFee) {
    throw new RuleViolation(`offered fee ${patch.offeredFee} exceeds max ${state.maxFee}`);
  }
  if (patch.agreedFee !== undefined) {
    if (patch.agreedFee > state.maxFee) throw new RuleViolation(`agreed fee ${patch.agreedFee} exceeds max ${state.maxFee}`);
    if (d.nextStatus !== "CONFIRMED") throw new RuleViolation("agreed fee set without confirmation");
  }
  if (d.nextStatus === "CONFIRMED" && state.status !== "CONFIRMED" && patch.agreedFee === undefined) {
    throw new RuleViolation("confirmation without an agreed fee");
  }
  if (d.email?.fee != null && d.email.fee > state.maxFee) {
    throw new RuleViolation(`email fee ${d.email.fee} exceeds max ${state.maxFee}`);
  }
  if (d.action === "COUNTER") {
    if (state.maxCounterUsed) throw new RuleViolation("maximum counteroffer already used");
    if (d.email?.fee !== state.maxFee) throw new RuleViolation("counteroffer must be exactly the approved maximum");
  }
  if ((patch.clarificationCount ?? 0) > 1) throw new RuleViolation("only one clarification is allowed");
  if (patch.clarificationCount === 1 && state.clarificationCount >= 1) throw new RuleViolation("clarification already used");
  if (patch.reminderCount === 1 && state.reminderCount >= 1) throw new RuleViolation("reminder already used");
  if (isFinal(d.nextStatus) && d.email?.expectsReply) throw new RuleViolation("final invitations cannot wait for a reply");
}
