/** Pre-build assessment (why this deserves an AI build). Evidence is taken from the case PDF and the Component Map. */
export interface Check { n: string; question: string; verdict: string; evidence: string[]; source: string; note?: string }
export const NINE_CHECKS: { group: string; tagline: string; checks: Check[] }[] = [
  {
    group: "Kill switches",
    tagline: "Any NO here stops the build.",
    checks: [
      { n: "01", question: "Problem real?", verdict: "YES", source: "Case brief §1; Component Map ‘Current pain’", evidence: ["Locking a campaign takes about nine days.", "About one deal in four closes above the approved rate.", "By the time a campaign is locked the launch window is often gone."] },
      { n: "02", question: "Workflow repeated?", verdict: "YES", source: "Case brief §1; Component Map ‘Repeated volume’", evidence: ["About four influencer campaigns a month.", "12–15 micro-creators per campaign ≈ 48–60 invitations a month.", "The same invite → read reply → negotiate fee loop repeats for every creator."] },
      { n: "03", question: "Input available?", verdict: "YES", source: "Glowleaf_Input_Template.xlsx; Case brief ‘The roster’", evidence: ["Creators sheet: creator_id, name, email, niche, standard_fee, max_fee.", "Invitations sheet: invite_id, creator_id, campaign, deliverables, post_deadline, manager_email.", "Creators are reachable by email only — a single channel the system can own."], note: "The supplied template contains exactly one sample creator (C001) and one sample invitation (INV-001); real campaigns carry 12–15. Larger scenarios in tests are synthetic." },
    ],
  },
  {
    group: "Sizing",
    tagline: "Is it worth building?",
    checks: [
      { n: "04", question: "Output valuable?", verdict: "YES", source: "Case brief ‘What the owner expects to see’", evidence: ["Every invitation ends as CONFIRMED, DECLINED, NO_RESPONSE or ESCALATED.", "Confirmed deals carry the agreed fee.", "One escalation email per invitation that needs a decision.", "One consolidated ‘Creator outreach summary’ once everything is accounted for."] },
      { n: "05", question: "Impact measurable?", verdict: "YES", source: "Case brief; Component Map ‘Owner target’", evidence: ["Baseline: ~9 days to lock a campaign.", "Target A: deals close within a day.", "Target B: summary within two hours of upload.", "Target C: zero deals above the approved maximum."], note: "Targets A and B are measured separately on every campaign page; neither is guaranteed because both depend on creator replies." },
      { n: "06", question: "ROI worth it?", verdict: "YES — directional", source: "Component Map evidence panel", evidence: ["Fewer manager hours spent emailing, chasing and negotiating.", "Fee overruns controlled by a hard ceiling.", "Lower risk of missing launch windows."], note: "The case gives no monetary ROI or hours-saved figure, so none is claimed. The app measures real processing time per campaign after go-live." },
    ],
  },
  {
    group: "Boundary",
    tagline: "Can it fail safely, and who owns it?",
    checks: [
      { n: "07", question: "Failure risk OK?", verdict: "YES — with controls", source: "Case brief constraints; Component Map ‘Hard guardrails’", evidence: ["Preflight validation blocks all sends on an invalid workbook.", "Approved max enforced in code and by a database trigger.", "Exclusivity / ad-usage requests escalated, never decided by AI.", "Opt-outs suppressed globally and re-checked before every send.", "Demo mode by default; live sending needs explicit approval."], note: "Residual risks: AI misclassification (mitigated by schema validation, confidence threshold, fee-in-text guard, no commitment without an explicit yes), email deliverability (bounce handling, failure visibility), workflow failure (durable jobs, retries, overdue warnings, manual trigger)." },
      { n: "08", question: "Judgment protected?", verdict: "YES", source: "Case brief: ‘That is the manager's call’", evidence: ["Exclusivity requests go to the manager.", "Paid-ad content usage requests go to the manager.", "The AI cannot exceed the approved fee or approve terms outside its authority.", "Manager decisions require exact written terms; vague notes never change state."] },
      { n: "09", question: "Owner clear?", verdict: "YES", source: "Case brief; Component Map Brand Manager row", evidence: ["The Brand Manager owns the process and the exceptions.", "Each escalation goes to the manager_email on that invitation.", "One consolidated summary is sent after all invitations are accounted for."] },
    ],
  },
];
