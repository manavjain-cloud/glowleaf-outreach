# SOURCE_ANALYSIS — Glowleaf AI Creator Outreach & Negotiation Agent

Inspection date: 2026-12-01. Every statement below comes from the files in the `Glowleaf` folder
(`D:\Glowleaf`). The originals were read but never modified. The app lives in `glowleaf-outreach/`,
and a **copy** of the template workbook is kept at `glowleaf-outreach/fixtures/` for demos and tests.

## 1. Files found

| # | File | Format | Status |
|---|------|--------|--------|
| 1 | `MESA_T2_Mid-term_Build_GlowleafSkincare.pdf` | PDF, 2 pages, 87 KB | Read in full |
| 2 | `Glowleaf_Input_Template.xlsx` | OOXML workbook, 2 worksheets | Unzipped a copy; inspected the raw XML of both sheets |
| 3 | `Glowleaf_AI_Component_Map.jpg` | JPEG, 6400 × 4000 | Read at full resolution, using cropped sections |

**Missing (reported, not invented):**
- The brief named a separate **"Nine Checks and evidence map"** document. It is **not in the folder as its own file**. The Nine Checks evidence **does appear inside the Component Map image** (section "NINE-CHECK EVIDENCE MAP"), so that is the source used.
- The brief named a **"supporting case analysis and solution document"**. It is **not in the folder**. Nothing was assumed about its contents.
- There is **no logo, brand palette or font file**. The UI uses the *proposed* palette from the build prompt and is labelled as a proposal.

## 2. Workbook structure (actual contents)

`xl/workbook.xml` defines two visible sheets, in this order: **`Creators`** (sheetId 1) and **`Invitations`** (sheetId 2).
There are no defined names, no formulas, and no shared-strings table: every string is an inline string (`t="inlineStr"`).
Row 1 is a styled header and is frozen (`ySplit=1`). `calcPr fullCalcOnLoad="1"` is set, but there are no formula cells.

### Sheet `Creators`: range A1:F2

| Col | Header | Row 2 value | Cell type |
|-----|--------|-------------|-----------|
| A | `creator_id` | `C001` | inline string |
| B | `name` | `Riya Kapoor` | inline string |
| C | `email` | `riya.kapoor@example.com` | inline string |
| D | `niche` | `Skincare` | inline string |
| E | `standard_fee` | `10000` | **number** (`t="n"`, style 3) |
| F | `max_fee` | `14000` | **number** (`t="n"`, style 3) |

### Sheet `Invitations`: range A1:F2

| Col | Header | Row 2 value | Cell type |
|-----|--------|-------------|-----------|
| A | `invite_id` | `INV-001` | inline string |
| B | `creator_id` | `C001` | inline string |
| C | `campaign` | `Glow Serum Launch` | inline string |
| D | `deliverables` | `1 Reel and 2 Stories` | inline string |
| E | `post_deadline` | `2026-12-15` | **inline string, not an Excel date** |
| F | `manager_email` | `manager@example.com` | inline string |

Parser implications:
- `post_deadline` arrives as an ISO string in the template. A user who retypes it in Excel may produce a true date cell (a serial number). The parser accepts **both** forms and rejects anything else.
- Fees are numeric cells. The parser also accepts numeric strings such as `"10,000"`, which are normalised and then flagged as a warning.
- There is no **currency column**. The brief says nothing about currency, even though the company is in Mumbai. The currency is therefore a setting, not an assumption.
- There is no separate **product column**. The brief says the invitation gives "the campaign and product", but the template only has `campaign`. The product is never derived from it (for example, "Glow Serum" from "Glow Serum Launch").
- The sample addresses are `@example.com` placeholders. Live mode blocks them.
- The template has **one creator and one invitation**, while the business runs 12–15 creators per campaign. Any larger scenarios in tests are synthetic and labelled as such.

## 3. Business requirements extracted from the PDF (the governing authority)

Context:
- Glowleaf is a DTC skincare brand in Mumbai.
- It runs about 4 influencer campaigns a month, each needing 12–15 micro-creators.
- The manager emails creators by hand and negotiates one by one. It takes about **9 days** to lock a campaign, and launch windows are lost.
- About **1 in 4** deals closes above the approved rate.
- Owner goals: deals **close in a day**, and the manager is not the bottleneck on every fee. The manager uploads the list, **hears back once**, and every creator is confirmed or clearly accounted for.

Input:
- An Excel roster with a creators sheet (ID, name, email, niche, standard fee, approved maximum fee) and an invitations sheet (invite ID, creator, campaign and product, deliverables, posting deadline, manager email).
- Creators are reachable **by email only**.

Rules:

| ID | Requirement (paraphrased from the PDF) |
|----|-----------------------------------------|
| R1 | Offer each creator the standard fee on file. |
| R2 | A request above standard, up to the approved maximum, can be agreed. |
| R3 | A request above the maximum gets one counter at the maximum, and never more, whatever is said about audience or other offers. |
| R4 | If the creator still wants more, the answer is a polite no. |
| R5 | A deal exists only when the creator has clearly said yes to a specific fee. |
| R6 | Exclusivity or ad-reuse rights not covered by the brief are neither agreed nor refused. They are the manager's call, and the manager is told. |
| R7 | An unclear reply gets one clarification. If it is still unclear, it is treated as a no. |
| R8 | No reply gets one reminder. If there is still no reply, the invitation is marked NO_RESPONSE and the creator is not contacted again. |
| R9 | A creator who asks not to be emailed again is never emailed again. |
| R10 | Each invitation needing a decision goes to the manager in a separate email with the subject `ESCALATION [INV-004]`. |
| R11 | When all invitations are dealt with ("within two hours of the upload"), the manager gets one email, subject `Creator outreach summary`, with one line per invitation: `INV-001 \| CONFIRMED \| 12000`, `… \| DECLINED \| -`, `… \| NO_RESPONSE \| -`, `… \| ESCALATED \| -`. |
| R12 | Every email subject starts with the invite ID, e.g. `[INV-001]`. |
| R13 | If the file is incomplete or makes no sense (missing sheet, an invitation for an unknown creator, a creator with no email, an invitation with no manager email), the manager is told clearly and **nothing goes out to creators**. |

## 4. Component Map interpretation (`Glowleaf_AI_Component_Map.jpg`)

Header facts:
- Repeated volume: 4 × 12–15 = 48–60 invitations a month.
- Current pain: about 9 days; about 1 in 4 deals over the approved rate.
- Owner target: deals in a day; complete accounting within 2 hours of the workbook upload.

Runtime path: 01 Manager upload → 02 Workbook validation → 03 Neon records → 04 Per-invite workflow → 05 Resend outreach → 06 Creator reply webhook → 07 Gemini extraction → 08 Rules decision → 09 Reply / escalation → 10 Final summary.

Six stages (columns): **Trigger, Input, Context, Processing, AI, Output.** Ten actors (rows):

| Actor | Trigger | Input | Context | Processing | AI | Output |
|---|---|---|---|---|---|---|
| Brand Manager | Start campaign | Upload .xlsx | Owns policy; manager_email per invite | Exception handling: fixes preflight errors, reviews only issues outside agent authority | **HUMAN REVIEW GATE**: approves or rejects exclusivity, ad-use rights and other uncovered terms | One escalation email per invite + one final summary |
| Creator | Receives invite (thread labelled with invite ID) | Campaign terms: product, deliverables, deadline, standard fee | Own rate card, availability | Replies by email: accept, counter, decline, ask, request terms, opt out | No model | Response signal |
| Glowleaf Workbook | File selected | Creators sheet | Invitations sheet | Relational join on creator_id; validate every reference | No AI | Valid input records; **any invalid file blocks all creator outreach** |
| Vercel Web App | Upload endpoint `POST /api/campaigns/upload` | XLSX + session | Schema + config | Preflight validation: sheets, columns, missing values, duplicate IDs, creator links, emails, dates, fee logic | Server-side Gemini call; keys never in the browser | Manager UI |
| Neon Postgres | Validation passed (batch stored only after preflight) | Records + events | State context: opt-outs, thread IDs, fee history, reminders, clarifications, timestamps | Safe updates: unique IDs, event de-dup, transactional | No AI; system of record | Queryable status |
| Vercel Workflows | Batch accepted | One workflow per invite, keyed by invite_id | Wait policy: max 1 reminder, max 1 clarification | Orchestrate: invite → wait → reply path, or reminder → second wait → close | Durable wait + AI call | Final state (one of the 4) |
| Gemini API | New reply | Email content | Grounding: campaign brief, creator terms, fee limits, current offer, thread | Structured extraction: fee, intent, explicit acceptance, opt-out, special-term flags | Gemini free tier: schema-bound JSON, **not final authority** | Normalised result: intent + fee + flags + confidence + suggested response |
| TypeScript Rules | Model result ready | Fields to check | Approved limits from Neon | Hard guardrails: never exceed max; max offered once; clarify once; remind once; stop on opt-out | **No LLM authority**: deterministic; validates every action before any send | Action decision: confirm only an explicit yes to a specific fee |
| Resend API | Send / receive | Recipient, `[INV-ID]` subject, body, thread IDs | Verified sender domain + protected webhook | Sends invite, negotiation, reminder, escalation, summary; forwards `email.received` | No AI; transport only | Email / webhook |
| GitHub | Developer push | Source code | Safe config; secrets never committed | Version + build to Vercel | No AI | Deployed version |

The map's "Open decisions / free-tier guardrails" panel lists:
1. The reply window and manager approval SLA must be set; a two-hour end-to-end result cannot be guaranteed.
2. Resend Free: 3,000 emails a month and 100 a day, and inbound mail counts; a Glowleaf-owned sender domain must be verified.
3. The escalation subject conflict.
4. Lower-than-standard fee handling is unspecified.
5. Vercel Hobby Cron runs once a day.
6. The Gemini free tier may use submitted content to improve Google products; use synthetic data for demos.

The map's stack panel names **SheetJS Community** for parsing. The build prompt names **ExcelJS**. ExcelJS (MIT) is used, as the build prompt instructs; see DECISIONS.md D-T3.

## 5. Nine Checks evidence (from the Component Map's evidence panel)

| # | Group | Check | Verdict | Evidence on the map |
|---|---|---|---|---|
| 01 | Kill switch | Problem real? | YES | 9-day manual close; ≈25% of deals exceed the approved rate |
| 02 | Kill switch | Workflow repeated? | YES | 4 campaigns/month × 12–15 creators = 48–60 invitations |
| 03 | Kill switch | Input available? | YES | Two-sheet Excel roster plus email-only creator contact |
| 04 | Sizing | Output valuable? | YES | Every invite ends with a status and, if confirmed, an agreed fee |
| 05 | Sizing | Impact measurable? | YES | Baseline 9 days; owner target ≤2 hours after upload; zero above max |
| 06 | Sizing | ROI worth it? | YES | Fewer manager hours spent chasing and negotiating; fee overruns controlled |
| 07 | Boundary | Failure risk OK? | YES | Preflight blocks all sends on an invalid input; max-fee and opt-out rules enforced |
| 08 | Boundary | Judgment protected? | YES | Manager gate for exclusivity, paid-ad reuse and uncovered commercial terms |
| 09 | Boundary | Owner clear? | YES | The Brand Manager owns exceptions and receives the consolidated summary |

The case gives no monetary ROI or hours-saved figure, and none is invented (check 06 is *directional*).

## 6. Conflicting requirements

| # | Conflict | Resolution |
|---|---|---|
| C1 | The escalation subject is `ESCALATION [INV-004]` (R10), but R12 says every subject *starts with* `[INV-ID]`. | A configurable subject policy, defaulting to `[INV-004] ESCALATION`, with the PDF's literal form one setting away (DECISIONS D-B1). |
| C2 | "Close in a day" (deal metric) vs "within two hours of the upload" (summary metric). | Two separate metrics and SLA indicators. Neither is guaranteed, because both depend on external replies. |
| C3 | The summary is "one email", but `manager_email` is given per invitation. | One summary per distinct manager email, covering that manager's invitations. With a single manager this is exactly one email (D-B6). |
| C4 | "Every email the system sends should start its subject with the invite ID", but the summary covers many invites and has the fixed subject `Creator outreach summary`. | The summary is the batch-level exception and uses the literal subject. |
| C5 | The map names SheetJS; the build prompt names ExcelJS. | ExcelJS, per the build prompt (D-T3). |

## 7. Unspecified decisions (exposed as settings or documented defaults)

- Fee currency, which is required before live sending.
- The initial reply wait and the post-reminder wait. Both are required before any launch; nothing is hardcoded.
- Lower-than-standard fee requests. The default is *escalate to the manager*.
- Handling of material terms other than exclusivity and ad reuse. The default is *escalate*; this is a defensive extension, labelled as such.
- Whether creators get a holding note on escalation (yes; it neither agrees nor refuses) and a courtesy close on decline (yes).
- How a creator's *question* is handled. It is answered only with workbook facts and counts as the one clarification.
- What happens to invitations whose creator is already suppressed (DECLINED, reason `SUPPRESSED`, no email).
- Email bounce and complaint handling.

## 8. Assumptions (labelled)

- **A1** The template's column headers are the contract. Matching is case-insensitive and ignores surrounding whitespace. Extra columns produce a *warning*, not an error.
- **A2** `invite_id` is unique within a workbook, but may repeat across campaigns. Internal identity is (campaign, invite_id) plus a UUID.
- **A3** A creator may appear in several invitations in one workbook (different campaigns). Each invitation is negotiated independently.
- **A4** "Dealt with" means every invitation holds one of the four final statuses. ESCALATED counts, because the AI has finished its part.
- **A5** Fees are whole currency units. Decimals are accepted up to 2 places.
