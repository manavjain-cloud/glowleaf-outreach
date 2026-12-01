import { z } from "zod";
import { feeAppearsInText } from "../rules/fees";

export const INTENTS = [
  "ACCEPT",
  "COUNTEROFFER",
  "DECLINE",
  "UNCLEAR",
  "SPECIAL_REQUEST",
  "OPT_OUT",
  "QUESTION",
  "OTHER",
] as const;
export type Intent = (typeof INTENTS)[number];

/** Structured interpretation of one creator email. The model's only job is to fill this in. */
export const ClassificationSchema = z.object({
  invite_id: z.string().max(40).nullable(),
  primary_intent: z.enum(INTENTS),
  additional_intents: z.array(z.enum(INTENTS)).max(8),
  /** The creator clearly says yes to collaborating (e.g. "Yes, I accept", "Happy to proceed"). */
  explicit_acceptance: z.boolean(),
  /** The creator clearly commits to doing the work at `requested_fee` ("Happy to do this for 12000"). */
  explicit_fee_commitment: z.boolean(),
  requested_fee: z.number().nonnegative().max(100_000_000).nullable(),
  fee_currency: z.string().max(10).nullable(),
  fee_ambiguous: z.boolean(),
  requests_exclusivity: z.boolean(),
  requests_paid_ad_usage: z.boolean(),
  other_material_requests: z.array(z.string().max(300)).max(10),
  is_declining: z.boolean(),
  is_opt_out: z.boolean(),
  needs_clarification: z.boolean(),
  question: z.string().max(500).nullable(),
  confidence: z.number().min(0).max(1),
  evidence: z.array(z.string().max(500)).max(10),
  summary: z.string().max(600),
  /** Optional one-sentence warm acknowledgement. No numbers, no commitments (filtered, D-T14). */
  acknowledgement: z.string().max(240).nullable(),
});
export type Classification = z.infer<typeof ClassificationSchema>;

/**
 * Deterministic post-validation of a schema-valid classification against the email itself.
 * - A requested fee that does not literally appear in the email is discarded (hallucination guard).
 * - A fee commitment without a fee is downgraded.
 * Returns the cleaned classification plus notes on any adjustment.
 */
export function sanitizeClassification(c: Classification, emailText: string): { value: Classification; notes: string[] } {
  const notes: string[] = [];
  const v: Classification = { ...c, additional_intents: [...c.additional_intents], evidence: [...c.evidence] };
  if (v.requested_fee !== null && !feeAppearsInText(v.requested_fee, emailText)) {
    notes.push(`Discarded model fee ${v.requested_fee}: amount not present in the email text.`);
    v.requested_fee = null;
    v.explicit_fee_commitment = false;
    v.fee_ambiguous = true;
  }
  if (v.explicit_fee_commitment && v.requested_fee === null) {
    notes.push("Fee commitment without a fee: downgraded.");
    v.explicit_fee_commitment = false;
  }
  if (v.is_opt_out && v.primary_intent !== "OPT_OUT" && !v.additional_intents.includes("OPT_OUT")) {
    v.additional_intents.push("OPT_OUT");
  }
  return { value: v, notes };
}

/** Gemini `responseSchema` (OpenAPI subset) mirroring ClassificationSchema. */
export const GEMINI_RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    invite_id: { type: "STRING", nullable: true },
    primary_intent: { type: "STRING", enum: [...INTENTS] },
    additional_intents: { type: "ARRAY", items: { type: "STRING", enum: [...INTENTS] } },
    explicit_acceptance: { type: "BOOLEAN" },
    explicit_fee_commitment: { type: "BOOLEAN" },
    requested_fee: { type: "NUMBER", nullable: true },
    fee_currency: { type: "STRING", nullable: true },
    fee_ambiguous: { type: "BOOLEAN" },
    requests_exclusivity: { type: "BOOLEAN" },
    requests_paid_ad_usage: { type: "BOOLEAN" },
    other_material_requests: { type: "ARRAY", items: { type: "STRING" } },
    is_declining: { type: "BOOLEAN" },
    is_opt_out: { type: "BOOLEAN" },
    needs_clarification: { type: "BOOLEAN" },
    question: { type: "STRING", nullable: true },
    confidence: { type: "NUMBER" },
    evidence: { type: "ARRAY", items: { type: "STRING" } },
    summary: { type: "STRING" },
    acknowledgement: { type: "STRING", nullable: true },
  },
  required: [
    "invite_id",
    "primary_intent",
    "additional_intents",
    "explicit_acceptance",
    "explicit_fee_commitment",
    "requested_fee",
    "fee_currency",
    "fee_ambiguous",
    "requests_exclusivity",
    "requests_paid_ad_usage",
    "other_material_requests",
    "is_declining",
    "is_opt_out",
    "needs_clarification",
    "question",
    "confidence",
    "evidence",
    "summary",
    "acknowledgement",
  ],
  propertyOrdering: [
    "invite_id",
    "primary_intent",
    "additional_intents",
    "explicit_acceptance",
    "explicit_fee_commitment",
    "requested_fee",
    "fee_currency",
    "fee_ambiguous",
    "requests_exclusivity",
    "requests_paid_ad_usage",
    "other_material_requests",
    "is_declining",
    "is_opt_out",
    "needs_clarification",
    "question",
    "confidence",
    "evidence",
    "summary",
    "acknowledgement",
  ],
} as const;
