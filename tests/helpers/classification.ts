import type { Classification } from "@/server/ai/schema";

/** Builds a schema-valid classification with neutral defaults (synthetic test data). */
export function cls(overrides: Partial<Classification> = {}): Classification {
  return {
    invite_id: "INV-001",
    primary_intent: "UNCLEAR",
    additional_intents: [],
    explicit_acceptance: false,
    explicit_fee_commitment: false,
    requested_fee: null,
    fee_currency: null,
    fee_ambiguous: false,
    requests_exclusivity: false,
    requests_paid_ad_usage: false,
    other_material_requests: [],
    is_declining: false,
    is_opt_out: false,
    needs_clarification: false,
    question: null,
    confidence: 0.95,
    evidence: [],
    summary: "test",
    acknowledgement: null,
    ...overrides,
  };
}
