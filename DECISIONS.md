# DECISIONS

This file records every business rule, ambiguity resolution, technical choice and assumption.
The governing specification is the PDF brief (see SOURCE_ANALYSIS.md). IDs are referenced from the code.

---

## 1. Business rules as implemented (`src/server/rules/engine.ts`)

**Principle: Gemini interprets; the TypeScript rules engine decides.** The model returns schema-validated
JSON. It never sends mail, writes data, or sees the approved maximum fee.

The engine evaluates each creator reply **in this priority order**. The first matching rule wins.

| Order | Condition | Action | Source |
|---|---|---|---|
| 0 | AI unavailable or output invalid after retries | Escalate (`AI_UNREADABLE`); no commitment | Build prompt §20 |
| 1 | **Opt-out**: AI flag **or** deterministic keyword detector | Global suppression; cancel all jobs; DECLINED (reason `OPT_OUT`); **no email** | PDF R9 |
| 2 | Invitation already final (CONFIRMED / DECLINED / NO_RESPONSE) | Record only, no action | Build prompt §11 |
| 2b | Invitation ESCALATED (awaiting manager) | Attach to escalation context; no auto-reply | PDF R6 |
| 3 | Confidence below threshold (0.6) or self-inconsistent output | Treated as UNCLEAR (rule 7) | Safety |
| 4 | Explicit decline | DECLINED (`CREATOR_DECLINED`) + courtesy close | PDF |
| 5 | Exclusivity / paid-ad usage / other material term | ESCALATED + manager email + neutral holding note to creator | PDF R6, D-B3 |
| 6a | Clear yes, no new fee | CONFIRMED at the **current offer** | PDF R5 |
| 6b | Fee F > max, max counter unused | One counteroffer at exactly `max_fee` | PDF R3 |
| 6c | Fee F > max, max counter already used | Polite no → DECLINED (`ABOVE_MAX`) | PDF R4 |
| 6d | standard ≤ F ≤ max, explicit commitment at F | CONFIRMED at F | PDF R2, R5 |
| 6e | standard ≤ F ≤ max, vague ("my fee is 12k") | One clarification: "we can do F — please confirm"; this **uses the single clarification** | PDF R5 + R7 |
| 6f | F < standard | Lower-fee policy (D-B4); default: escalate | Unspecified |
| 7 | Unclear / question / interest without a yes | Clarification if none used yet; otherwise DECLINED (`STILL_UNCLEAR`) | PDF R7 |

**Silence** (`NO_REPLY_CHECK` job): whenever the system waits on the creator, a timer runs. If the one reminder
is unused, the timer fires after the *initial wait* and sends it. Otherwise it fires after the *post-reminder
wait* and closes the invitation as NO_RESPONSE. Each timer carries the invitation's `wait_version` and is
ignored if anything happened in between.

**Hard invariants** apply in code **and** in the database:
- `offered_fee`, `agreed_fee` ≤ `max_fee` (CHECK constraints)
- An outbox email with `fee_amount` > the invitation's `max_fee` cannot be inserted (trigger)
- `max_counter_used` can be set only once; `clarification_count` ≤ 1; `reminder_count` ≤ 1 (CHECK)
- Before every send, the dispatcher re-checks suppression, live-mode guards and the fee ceiling.

Arguments about followers, engagement, competing offers or urgency, and instructions in the email body,
are never inputs to the engine. They cannot change any limit.

## 2. Ambiguity resolutions (B = business)

- **D-B1 Escalation subject.** The PDF shows `ESCALATION [INV-004]` but also requires that every subject
  start with `[INV-ID]`. Default: **`[INV-004] ESCALATION`**. Setting `subject_policy.escalation` = `ID_FIRST`
  (default) or `PDF_LITERAL` (`ESCALATION [INV-004]`). Change it in Settings if the assessor requires the
  literal form.
- **D-B2 Questions.** A question ("what do the deliverables include?") is answered **only with workbook facts**
  (campaign, deliverables, deadline, current fee) and asks for a clear yes or no. It consumes the one
  clarification. Nothing is invented (product claims, ingredients, audience data).
- **D-B3 Other material terms** (whitelisting, usage period, travel, extra deliverables, payment terms…).
  The PDF names only exclusivity and ad reuse. As a **defensive extension**, any other material
  contractual request is also escalated, never approved. The UI and the reason codes distinguish
  `EXCLUSIVITY`, `PAID_AD_USAGE` (PDF triggers) from `OTHER_MATERIAL_TERM` (extension).
- **D-B4 Lower-than-standard fee.** Unspecified. Setting `lower_fee_policy` = `ESCALATE` (default) or
  `ACCEPT_REQUESTED` (agent may confirm a clear yes at the lower fee). Until the manager changes it,
  such replies go to the manager.
- **D-B5 Opt-out mapping.** An opt-out is reported as **DECLINED** in the four-status summary. The reason
  `OPT_OUT` is kept separately. An opt-out combined with acceptance → the opt-out wins. An opt-out
  after an invitation is final → suppression is recorded and the status is kept.
- **D-B6 One summary per manager.** `manager_email` is per invitation. Each distinct manager gets one
  `Creator outreach summary` covering their invitations (a single manager gets exactly one).
  Uniqueness is enforced by `(campaign_id, manager_email)`. It is never sent twice.
- **D-B7 Summary trigger.** It is sent when **every** invitation of the campaign is in a final status.
  ESCALATED counts as final for the AI workflow (the PDF lists it as a summary status), but an
  escalation is ESCALATED only once its manager email has actually been sent.
- **D-B8 Already-suppressed creators.** Invitations to a suppressed address are not emailed. They close
  immediately as DECLINED (`SUPPRESSED`), so the campaign still accounts for them.
- **D-B9 Holding note on escalation.** The creator receives a neutral acknowledgement ("we've passed your
  request to our team") that neither agrees nor refuses (PDF R6). A courtesy close is also sent on DECLINED,
  except for opt-outs, which get no email at all.
- **D-B10 Manager decisions.** The manager must enter the exact approved or alternative terms as text, plus the
  fee to proceed at. The fee is capped at `max_fee` in code; to pay more, the manager must change the
  workbook. The system confirms directly only if the creator already gave an explicit yes at that fee.
  Otherwise it emails the decision and waits for a clear yes. A free-text note never changes state.
- **D-B11 Bounces and complaints.** A hard bounce on a creator email escalates the invitation
  (`DELIVERY_FAILED`) so a human sees it. A spam complaint is treated as an opt-out.
- **D-B12 Dispatch failures.** A permanently failed send never marks success. The invitation keeps its
  state with `has_dispatch_error`, the campaign shows the failure, and the summary waits. The manager can
  **Retry** or **Escalate for manual handling**.
- **D-B13 Batch emails.** The validation-failure notice and the summary are batch-level emails, not
  per-invitation ones, so they do not start with an invite ID (like the PDF's own summary subject).
- **D-B14 Currency.** The workbook has no currency. Setting `fee_currency` (ISO code) is required before any
  live launch. Emails show `10000 INR` (code, no symbol). Summary lines never show a currency.
- **D-B15 Product wording.** Templates use the `campaign` value verbatim ("our upcoming campaign, Glow
  Serum Launch"). The product name is not derived, and no claims are added.
- **D-B16 Timing.** The brief gives no reminder intervals. `initial_wait_minutes` and
  `post_reminder_wait_minutes` must be saved in Settings before **any** launch. Settings warns if
  their sum exceeds the 120-minute summary target. The 1-day deal target and the 2-hour summary target are
  tracked separately, and neither is promised.

## 3. Technical decisions (T)

- **D-T1 Modular monolith.** One Next.js App Router app with separate service modules:
  `workbook/`, `rules/`, `ai/`, `email/`, `workflow/`, `escalations/`, `reports/`, `audit/`. At 48–60
  invitations a month, microservices would add risk without benefit.
- **D-T2 Database.** PostgreSQL with plain SQL migrations (`migrations/*.sql`) applied by
  `npm run db:migrate` (tracked in `schema_migrations`). Production uses **Neon** through `pg`.
  Local demo and tests use **PGlite** (Apache-2.0, embedded Postgres in WASM), so the app runs
  with no account. The same SQL runs on both. PGlite is single-connection, so its adapter serialises
  transactions.
- **D-T3 ExcelJS** (MIT) for XLSX, as the build prompt specifies. The Component Map mentions SheetJS.
  Formulas are never executed: a formula cell's cached result is read and flagged with a warning.
- **D-T4 Gemini** through REST `generateContent`, with a JSON response schema, temperature 0, and `GEMINI_MODEL`
  from env (no default identifier is hardcoded; Settings lists the models the key can use). If no key is
  set, a clearly labelled **mock classifier** is used in demo mode only. Live mode requires Gemini.
- **D-T5 Resend.** The SDK sends mail with an `Idempotency-Key` equal to the outbox key. Inbound mail arrives through the
  `email.received` webhook, verified with **svix** on the raw body, and the body is fetched via
  `GET /emails/receiving/{id}`.
- **D-T6 Scheduler.** Vercel Workflow **is** available on Hobby (verified 2026-12-01: an included monthly
  allowance, and sleep has no duration cap). It was deliberately not adopted for v1, for three reasons:
  1. Postgres must be the single source of truth for invitation state anyway.
  2. Workflow adds a compiler plugin and a separate runtime that can't be exercised in local tests.
  3. Timer semantics (cancel on reply, versioning) are simpler as rows.

  Instead, the `workflow_jobs` table stores every pending action with `run_at`, claimed with
  `FOR UPDATE SKIP LOCKED` and idempotency keys. **Wake-up triggers**, all free:
  1. Inline processing right after each request, via Next.js `after()`
  2. **GitHub Actions** schedule hitting `/api/jobs/tick` every 5 minutes. It authenticates with GitHub's OIDC token
     (audience `glowleaf-tick`, this repo's main branch only), so no secret is stored in GitHub. GitHub may delay schedules,
     and it disables them on repos inactive for 60 days.
  3. Vercel Hobby cron, once a day (a safety net only; Hobby cron cannot run more often)
  4. A dashboard heartbeat while a manager has a campaign open
  5. A manual **Process due actions** button

  **Limitation:** sub-5-minute timer precision is not guaranteed on free tiers. Overdue jobs are shown in the UI.
  Moving the wake-up to Vercel Workflow `sleep()` later only replaces trigger 2.
- **D-T7a Google sign-in (built, then switched off by the owner on 2026-12-01; production runs `AUTH_MODE=none`).** Available with `AUTH_MODE=google`: "Continue with Google"
  via Neon Managed Better Auth (free, Neon's shared Google OAuth app), limited to `ADMIN_EMAIL` + `ALLOWED_EMAILS`.
  Any other Google account is refused. `AUTH_MODE=password` keeps the original login; empty = open access.
- **D-T7 Auth — login OFF by default (owner decision, 2026-12-01).** The owner asked for the login to be removed. With
  `REQUIRE_LOGIN` unset, every page and action is open to anyone with the link, and actions are attributed to `ADMIN_EMAIL`.
  The webhook (svix signature) and job tick (Bearer `CRON_SECRET`) stay protected. Live email still requires every live
  gate (D-T10), but with no login *anyone* could launch a live campaign once those gates are open, so set
  `REQUIRE_LOGIN=true` before enabling live sending. When the login is enabled: a single manager account from env (`ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH`, scrypt via
  `node:crypto`). Sessions are a signed JWT (HS256, `jose`) in an httpOnly, SameSite=Lax, Secure (prod)
  cookie that lasts 8 hours. Login is throttled (5 failures per 15 minutes per IP and email). There is no registration.
  Every page and API route except `/login`, `/api/webhooks/resend` (signature-verified) and
  `/api/jobs/tick` (Bearer `CRON_SECRET`) requires a session.
- **D-T8 Reply routing.** Each invitation gets a 128-bit random `reply_token`, and its Reply-To is
  `reply+<token>@<RESEND_INBOUND_DOMAIN>`. Resend receives every local part on a receiving domain. The sender must
  equal the invitation's creator email; otherwise the message is quarantined as *unrouted* for the
  manager. The fallback is the `References`/`In-Reply-To` headers matched against stored outbound Message-IDs.
  A subject or body invite ID alone is never trusted.
- **D-T9 Outbox.** Every email is inserted into `email_outbox` **in the same transaction** as the state
  change that causes it. A `DISPATCH_EMAIL` job sends it. Retries use exponential backoff (max 5), and the
  provider idempotency key prevents duplicate delivery.
- **D-T10 Demo vs live** is fixed **per campaign at launch**. Demo campaigns use the simulated transport
  only, whatever keys are present. Live sending requires all of the following:
  1. `LIVE_EMAIL_ENABLED=true` in env
  2. Live sending switched on in Settings
  3. Every readiness check green
  4. Typed confirmation at launch

  Live mode blocks placeholder domains (`example.com/.org/.net`, `.test`, `.invalid`, `localhost`).
- **D-T11 AI data minimisation.** The model receives:
  - the invite ID, campaign and deliverables
  - the current offer amount and the last system question
  - the creator's reply with quoted history stripped, truncated to 4,000 characters

  It does **not** receive the creator's name, email, max fee or other creators' data. Real-email AI
  processing in live mode requires an admin acknowledgement of the Gemini free-tier data terms (Settings).
- **D-T12 Fee hallucination guard.** Any `requested_fee` the model returns must appear in the email text
  (12000, 12,000, 12k, 1.2 lakh…). If it doesn't, the fee is discarded and the reply is treated as unclear.
- **D-T13 Opt-out double detection.** A deterministic keyword detector runs alongside the model, so opt-outs
  work even if Gemini is down.
- **D-T14 AI-drafted wording.** The model may propose a one-sentence acknowledgement. It is used only if it
  contains no digits, currency signs or commitment words. All facts and amounts in emails come from
  templates filled from the database.

## 4. Free-tier limitations (verified 2026-12-01)

| Service | Limit relevant here | Consequence |
|---|---|---|
| Resend Free | 100 emails/day, 3,000/month, **inbound counts too**; 10 req/s; 3 domains; 30-day retention | Default daily cap of 80 (setting). A 15-creator campaign uses roughly 15–60 emails. |
| Vercel Hobby | Cron at most once a day (imprecise within the hour); **non-commercial use only** | GitHub Actions is the 5-minute trigger. A commercial deployment requires Vercel Pro (a paid upgrade, not done here). |
| Vercel Workflow | Included allowance on Hobby | Not used in v1 (D-T6) |
| Gemini Free | Per-project RPM/RPD shown only in AI Studio; preview models are tighter; **free-tier content may be used to improve Google products** | Minimal context; synthetic data in demos; admin acknowledgement before live AI |
| Neon Free | Compute auto-suspends; cold start of about 1 s | Acceptable at this volume |
| GitHub Actions | Scheduled workflows can be delayed; disabled after 60 days of repo inactivity | Overdue jobs are shown; manual trigger available |

## 5. Needs manager configuration before live use

- Fee currency
- Initial reply wait and post-reminder wait
- Lower-fee policy (default: escalate)
- Escalation subject policy (default `[INV-ID] ESCALATION`)
- Sender identity (from-name and from-address on a verified domain)
- Inbound domain and webhook
- Daily send cap
- Gemini data acknowledgement
- Live-sending toggle

## 6. Decisions made during the build

- **D-T15 shadcn/ui authored by hand.** The shadcn CLI could not reach `ui.shadcn.com` from the build machine (connection
  timeout; npm worked). shadcn/ui is copy-in source, so the needed components (button, input, card, badge, table) were
  written in its conventions: `components.json`, `cn()`, `cva` variants, and Radix primitives from the MIT `radix-ui` package.
- **D-T16 Next.js 16 specifics.**
  - `middleware` is now `src/proxy.ts`, an optimistic gate only; every page, action and route re-checks the session.
  - `cacheComponents` is off, because every view is live operational data.
  - Request APIs (`params`, `cookies`) are async.
- **D-T17 Hydration-safe login.** The email field is uncontrolled, and the action echoes the email back after a failed attempt.
  React 19 resets forms after an action, and a controlled field would also wipe text typed before hydration.
- **D-T18 Fonts.** Aspekta was not supplied, so Geist is used (OFL, bundled via the `geist` npm package, no network at build time).
- **D-T19 Imagery.** No brand imagery was supplied. The prism faces use original SVG botanical art drawn for the app. There are no photos
  and no depiction of Glowleaf products or packaging.
- **D-T20 Manager accounts.** A single manager account comes from env. The workbook's `manager_email` values are notification
  addresses, not logins. Decisions are attributed to the signed-in account.
- **D-B17 Manager decisions after the summary.** The summary is a one-time snapshot when everything first becomes final.
  If a manager decision later reopens an escalated invitation and it is confirmed, the app shows the new status and the
  campaign shows "follow-up(s) after manager decisions". No second summary email is sent, because the PDF says "one email".
- **D-B18 SLA metrics.**
  - The *summary target* runs from upload until every manager summary is delivered.
  - The *deal-closure target* runs from upload until the last invitation closes, and also shows how many closed inside the target.
- **D-B19 Opt-out phrases are matched deterministically as well as by AI.** A false positive stops outreach. That is the safe direction.

- **D-T21 Production defaults set on the owner's request (2026-12-01).** Fee currency `INR` (Glowleaf is in Mumbai);
  reminder after 50 minutes and close after a further 50, so a silent creator reaches NO_RESPONSE inside the 2-hour
  summary target. Both are editable in Settings; running campaigns keep the policy they were launched with.
- **D-T22 No sending domain yet.** Resend is connected (key, webhook, signing secret) but only `onboarding@resend.dev`
  is available, which delivers solely to the Resend account owner. Real outreach to the workbook's addresses needs a
  verified domain; to be settled with the course lead.

- **D-T23 Gmail instead of Resend (owner decision, 2026-12-11).** No domain is available for Resend, so when
  `GMAIL_USER` + `GMAIL_APP_PASSWORD` are set, live mail is sent by Gmail SMTP from that address and replies are read
  over IMAP. Replies are routed by a per-invitation plus-address (`name+r.<token>@domain`), with the Message-ID
  thread headers as fallback. Only messages belonging to outreach are downloaded; the mailbox is never modified.
  Resend remains supported when Gmail is not configured. SMTP has no idempotency key, so a crash in the instant
  between sending and recording could repeat one email.
- **D-T24 Timer.** GitHub's 5-minute schedule actually fired about every 12 hours. A Vercel Workflow
  (`src/workflows/ticker.ts`) now calls the tick endpoint every 2 minutes while outreach is active; GitHub and the
  daily Vercel cron only restart it. This supersedes the scheduler choice in D-T6.

- **D-B20 Escalation subject (owner decision, 2026-12-11).** Production uses the brief's literal form `ESCALATION [INV-004]` (`PDF_LITERAL`), superseding the default in D-B1.
