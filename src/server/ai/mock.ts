/**
 * MOCK classifier — keyword heuristics for demo mode without a Gemini key and for automated tests.
 * It is clearly labelled as "mock" everywhere it is used and is never selected for live campaigns.
 * Its output passes through exactly the same schema validation and rules engine as Gemini's.
 */
import type { Classifier, ClassifyContext, ClassifyResult } from "./classifier";
import { ClassificationSchema, type Classification, type Intent } from "./schema";
import { extractFeeCandidates } from "../rules/fees";
import { detectOptOut } from "../rules/optout";

const RE = {
  hedge: /\b(maybe|might|perhaps|possibly|not sure|let'?s discuss|discuss|thinking about|consider|interesting)\b/i,
  accept: /\b(yes|yep|yeah|sure|happy to|glad to|i accept|accepted|works for me|count me in|i'?m in|let'?s do it|i can (?:proceed|do (?:it|this))|sounds good|agreed|i agree|i confirm|confirmed|okay|ok)\b/i,
  commitAtFee: /\b(happy to|glad to|can|will|i'?ll|accept|proceed|do (?:it|this)|works)\b[^.?!]{0,40}\b(for|at)\b/i,
  decline: /\b(not interested|no thanks|no, thank|i'?ll pass|i will pass|decline|can'?t (?:do|take) (?:this|it)|cannot (?:do|take)|unable to (?:do|take)|not available|won'?t be able|not for me|have to pass)\b/i,
  exclusivity: /\bexclusiv/i,
  paidAds: /\b(paid (?:ads?|media|advertis\w*|promotion)|whitelist\w*|boost(?:ing|ed)?\b|(?:re-?use|repurpose|use)\b[^.?!]{0,40}\b(?:ads?|advertis\w*)|ad usage|usage rights)\b/i,
  material: /\b(advance payment|upfront|payment terms|paid in advance|travel|extra deliverables?|additional deliverables?|usage period|contract (?:length|term)|deadline extension|extend the deadline)\b/i,
  question: /\?|\b(could you explain|can you explain|what (?:do|does|are|is)|how (?:many|long|much)|when is|which)\b/i,
  belowEnough: /\b(at least|minimum|can'?t go below|cannot go below|won'?t go below|insist|non-negotiable|firm)\b/i,
};

export function mockInterpret(text: string, ctx?: Pick<ClassifyContext, "inviteCode" | "subject">): Classification {
  const t = text.trim();
  const opt = detectOptOut(t).optOut;
  const fees = extractFeeCandidates(t);
  const fee = fees.length === 1 ? fees[0] : fees.length > 1 ? Math.max(...fees) : null;
  const hedged = RE.hedge.test(t);
  const isQuestion = RE.question.test(t);
  const declining = RE.decline.test(t) && !RE.exclusivity.test(t) && !RE.paidAds.test(t);
  const accept = RE.accept.test(t) && !hedged && !declining && !(isQuestion && fee !== null && !/\b(yes|happy|glad)\b/i.test(t));
  const commitment = fee !== null && accept && (RE.commitAtFee.test(t) || /\b(accept|confirm)\b/i.test(t));
  const exclusivity = RE.exclusivity.test(t);
  const paidAds = RE.paidAds.test(t);
  const material = t.match(RE.material);

  let primary: Intent = "UNCLEAR";
  const extra: Intent[] = [];
  if (opt) primary = "OPT_OUT";
  else if (exclusivity || paidAds || material) primary = "SPECIAL_REQUEST";
  else if (declining) primary = "DECLINE";
  else if (fee !== null && !(accept && fees.length === 1 && commitment)) primary = "COUNTEROFFER";
  else if (accept) primary = "ACCEPT";
  else if (isQuestion) primary = "QUESTION";
  if (accept && primary !== "ACCEPT") extra.push("ACCEPT");
  if (fee !== null && primary !== "COUNTEROFFER") extra.push("COUNTEROFFER");

  const clear = opt || declining || exclusivity || paidAds || !!material || accept || fee !== null || isQuestion;
  const value: Classification = {
    invite_id: ctx?.subject.match(/\[([A-Za-z0-9._\-/]{1,40})\]/)?.[1] ?? ctx?.inviteCode ?? null,
    primary_intent: primary,
    additional_intents: extra,
    explicit_acceptance: accept,
    explicit_fee_commitment: commitment,
    requested_fee: fee,
    fee_currency: /₹|\brs\.?|\binr\b/i.test(t) ? "INR" : null,
    fee_ambiguous: fees.length > 1,
    requests_exclusivity: exclusivity,
    requests_paid_ad_usage: paidAds,
    other_material_requests: material ? [material[0]] : [],
    is_declining: declining,
    is_opt_out: opt,
    needs_clarification: isQuestion || !clear || hedged,
    question: isQuestion && !accept ? t.split(/(?<=\?)/)[0].slice(0, 300).trim() : null,
    confidence: clear && !hedged ? 0.85 : 0.5,
    evidence: [t.slice(0, 160)],
    summary: `Mock heuristic interpretation: ${primary.toLowerCase().replace(/_/g, " ")}${fee !== null ? ` (fee ${fee})` : ""}.`,
    acknowledgement: null,
  };
  return ClassificationSchema.parse(value);
}

export class MockClassifier implements Classifier {
  readonly provider = "mock" as const;
  readonly model = "mock-heuristics";
  /** Test hooks */
  public failWith: { error: string; retryable: boolean } | null = null;
  public override: ((ctx: ClassifyContext) => Classification) | null = null;

  async classify(ctx: ClassifyContext): Promise<ClassifyResult> {
    const base = { provider: this.provider, model: this.model, attempts: 1, latencyMs: 0 };
    if (this.failWith) return { ok: false, ...this.failWith, ...base };
    const value = this.override ? this.override(ctx) : mockInterpret(ctx.creatorText, ctx);
    return { ok: true, value, ...base };
  }
}
