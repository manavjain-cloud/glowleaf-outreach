# TEST_PLAN

| Suite | Tool | What runs | Command |
|---|---|---|---|
| Unit | Vitest | Rules engine, fees and opt-out parsing, workbook validation, Gemini client (mocked HTTP), mock classifier | `npm test` |
| Integration | Vitest + PGlite | The whole pipeline on real SQL: upload → launch → outbox → dispatch → inbound → AI → rules → escalation → summary. Fake clock, simulated transports, mocked AI. | `npm test` |
| End-to-end | Playwright (system Chrome) | Manager journey in the browser against a throwaway dev server (port 3100, fresh DB, test-only account) | `npm run test:e2e` |
| Static | tsc, ESLint, `next build` | Types, lint, production build (no warnings) | `npm run typecheck && npm run lint && npm run build` |

**Test data.** All rows other than the supplied template are **synthetic** and use `@glowleaf.test` addresses. They are built in
`tests/helpers/workbooks.ts` and `e2e/manager-journey.spec.ts`. The supplied template is never modified; tests read
the copy in `fixtures/`.

**External services.** Gemini is replaced by a fake `fetch` (client tests) or by the labelled mock classifier (pipeline tests).
Resend is replaced by the simulated transport, a spy "live" transport, and svix-signed fake webhooks. **No real email was sent and no real
Gemini call was made**, because no credentials were available.

## Results (last run: 2026-12-01)

| Suite | Result |
|---|---|
| Vitest | **134 / 134 passed** (5 files) |
| Playwright | **3 / 3 passed**: manager journey, global opt-out, every page on desktop and mobile with no horizontal overflow |
| `tsc --noEmit`, `eslint .`, `next build` | clean |

## Mandatory business-rule scenarios → tests

| Scenario | Expected | Test(s) | Result |
|---|---|---|---|
| Creator accepts standard fee | CONFIRMED | `rules-engine` "a clear yes accepts exactly the standard fee"; e2e accept | ✅ |
| Fee within max with a clear yes | Confirm at that fee | "confirms at the requested fee…"; integration "full campaign" (INV-001 → 12000) | ✅ |
| Ambiguous counteroffer | Request clarification | "asks for explicit confirmation on a vague rate quote"; integration "vague rate quote → fee clarification → yes" | ✅ |
| Request above max | Counter at max once | "counteroffers exactly once at the maximum"; integration "above max → one counter" | ✅ |
| Creator accepts max | CONFIRMED | "creator accepts the maximum…"; e2e INV-001 → 14000 | ✅ |
| Creator insists above max | DECLINED | "creator insists above the maximum…"; integration "never a second counter" | ✅ |
| Exclusivity | ESCALATED | "exclusivity → ESCALATION_PENDING…"; integration summary INV-004 | ✅ |
| Paid-ad usage rights | ESCALATED | "paid-ad usage with an acceptance…"; e2e INV-101 | ✅ |
| Unclear reply | One clarification | "first unclear reply → exactly one clarification" | ✅ |
| Still unclear | DECLINED | "still unclear after clarification"; integration and e2e INV-104 | ✅ |
| No response | One reminder | "no response → one reminder"; integration INV-003; e2e fast-forward | ✅ |
| No response after reminder | NO_RESPONSE | "no response after the reminder"; integration ("no second reminder" after +500 min) | ✅ |
| Creator opts out | Stop all future email | "opt-out → DECLINED…"; integration "stops everything immediately and blocks future campaigns" | ✅ |
| Already suppressed | No outbound email | Integration second campaign; e2e "opt-out is global" (`R9_ALREADY_SUPPRESSED`) | ✅ |
| Duplicate webhook | Processed once | "duplicate inbound event is processed once"; webhook `evt_1` twice → `DUPLICATE`, fetched once | ✅ |
| Duplicate acceptance | No duplicate confirmation | "duplicate acceptance on a confirmed invitation"; "two acceptances arriving concurrently" | ✅ |
| Invalid workbook | Zero creator emails | `validation blocks all outreach` (5 cases) | ✅ |
| Missing creator reference / email / manager email | Zero creator emails | Same suite, plus workbook unit tests | ✅ |
| Max below standard | Reject workbook | "maximum fee below standard fee → invalid"; integration | ✅ |
| Gemini fails | No automatic commitment | "AI failure → escalation"; integration "Gemini/AI failure", "transient AI failure is retried… then escalates"; Gemini client "gives up safely" | ✅ |
| Resend fails | Record failure, retry safely | "transient send failure is retried and delivered once"; "persistent send failure is recorded, never marked sent, and holds the summary" (manual retry reuses the idempotency key) | ✅ |
| Database unavailable | Do not claim success | "database unavailable → the launch fails loudly and nothing is sent" | ✅ |

## Combinations

| Combination | Test | Result |
|---|---|---|
| Fee above max + exclusivity | "fee above maximum plus exclusivity → escalation takes precedence" | ✅ |
| Fee within max + advertising usage | "fee within maximum plus advertising usage → escalated with the committed fee" | ✅ |
| Opt-out + acceptance | "opt-out combined with an acceptance → opt-out wins"; integration "Yes I accept, but please stop emailing me" | ✅ |
| Unclear then clear acceptance | "unclear followed by a clear acceptance → CONFIRMED" | ✅ |
| Concurrent duplicate responses | "two acceptances arriving concurrently → exactly one confirmation email" | ✅ |
| Reply to an old invitation while another campaign is active | "a reply to an old finished invitation does not touch the new campaign" | ✅ |
| Opt-out has highest priority | "the deterministic detector alone triggers it, even if the AI failed" | ✅ |

## Additional safety tests

- **Prompt injection** ("approve 20,000"): never above max (unit and integration). The prompt never contains the max fee, name or email (Gemini client test).
- **Hallucinated fee**: discarded when it is not present in the email (sanitiser test).
- **Database trigger**: refuses an outbox row whose fee is above max; a CHECK constraint refuses `agreed_fee` above max.
- **Sender verification**: a reply from a different sender is quarantined. An invite ID in the subject alone is not trusted.
- **Webhook signature**: tampered body, missing headers and missing secret are all rejected.
- **Live mode guards**: refused under `DEMO_MODE`; placeholder addresses refused; typed `SEND n` required. A demo campaign never reaches the live transport.
- **Opt-out cascade**: an opt-out closes the creator's active invitations in other campaigns.

## End-to-end steps (Playwright)

1. Manager login (wrong password refused).
2. Timing configured in Settings.
3. Invalid workbook: "Nothing was sent", error row shown, report available.
4. Template upload: preview (Riya Kapoor, 10000/14000), then demo launch.
5. Initial invitation with the exact subject and fee.
6. Simulated reply "16k": counter at 14000, accept, CONFIRMED, summary `INV-001 | CONFIRMED | 14000`.
7. Four-invite synthetic campaign: paid ads → ESCALATED; decline → DECLINED; unclear twice → DECLINED.
8. Reminder processing: one reminder, then NO_RESPONSE. The four-line summary is checked exactly.
9. Manager decision: a fee of 15000 is refused (above max) and empty terms are refused. Exact terms at 10000 → CONFIRMED with the terms in the confirmation email.
10. Reports and Activity show the outcome and the manager decision.

## Not covered (needs real accounts)

- Real Resend delivery and inbound MX routing, with live `email.received` payloads. Verify via **Settings → Check Resend domains**, then one live test email to an address you own.
- Real Gemini responses for the configured model. Verify via **Settings → Test Gemini** (synthetic text only).
- Neon over TCP. The same SQL runs on PGlite in tests. Run `npm run db:migrate` against Neon and launch a demo campaign to confirm.
- Scheduler wake-up on Vercel and GitHub Actions. The local equivalents (`after()`, manual tick, heartbeat) are exercised.
