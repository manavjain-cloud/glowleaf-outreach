# COMPONENT_MAP — implemented architecture

This map keeps the supplied map's six stages (Trigger → Input → Context → Processing → AI → Output) and gives each actor its own row,
traced to the code that implements it. The interactive version is in the app under **More → Component map**
(`src/content/component-map.ts`).

Legend: 🧑 human · 📥 data input · 🧭 context · ⚙️ deterministic rules · 🤖 AI interpretation · ✉️ email · 🗄️ persistence · ⏱️ scheduled

| Actor | 01 Trigger | 02 Input | 03 Context | 04 Processing | 05 AI | 06 Output |
|---|---|---|---|---|---|---|
| **Brand Manager** | 🧑 Signs in, opens Upload | 📥 Drops .xlsx, reviews errors/preview | 🧭 Sets currency, timing, lower-fee & subject policy, approves live sending | 🧑 Fixes preflight errors, retries failed emails, handles only out-of-authority issues | 🧑 **HUMAN REVIEW GATE**: approve / reject / alternative / decline, with *exact* terms and fee ≤ max (`escalations/service.ts`, `decideManager`) | ✉️ One escalation email per invite + one summary per manager |
| **Creator** | ✉️ Invite with `[INV-ID]` subject and secret Reply-To token | 📥 Campaign, deliverables, deadline, standard fee | — own rate card | 🧑 Replies in own words | — no model | 📥 Accept / counter / decline / ask / terms / opt-out / silence |
| **Glowleaf Workbook** | 📥 `POST /api/campaigns/upload` | 📥 Creators sheet | 📥 Invitations sheet | ⚙️ Join on `creator_id`, validate every reference (`workbook/validate.ts`) | — no AI; formulas never executed | 🗄️ Invitation snapshots; **any error blocks all creator outreach** |
| **Web Application** (Next.js 16) | 📥 Session-checked upload route, `proxy.ts` gate | 🧭 Bytes + manager JWT | 🧭 Server-only env (`config/env.ts`) | ⚙️ Preflight: sheets, columns, blanks, duplicates, links, emails, dates, fees | 🤖 Gemini called only server-side | 🧑 Validation report, live progress, SLA, reports |
| **Neon PostgreSQL** | 🗄️ Campaign row only after an explicit launch of a valid file | 🗄️ creators, invitations, email_messages, ai_classifications, manager_* , email_outbox, workflow_jobs, events, audit | 🧭 Suppressions, thread IDs, counters, wait_version | ⚙️ Row locks, unique idempotency keys, CHECKs, **fee-ceiling trigger** | — system of record | 🗄️ Every dashboard number is a live query (`queries.ts`) |
| **Workflow Orchestrator** (Postgres jobs, D-T6) | ⏱️ Launch queues one INVITE dispatch per invite | ⏱️ Jobs keyed by invitation | 🧭 Wait policy snapshot; max 1 reminder / clarification / max-counter | ⏱️ invite → wait → reply path, or reminder → wait → NO_RESPONSE (`processor.ts`) | ⏱️ `NO_REPLY_CHECK` rows with `run_at`; `CLASSIFY_MESSAGE` on reply. Woken by `after()`, GitHub Actions (5 min), daily cron, heartbeat, manual | 🗄️ CONFIRMED / DECLINED / NO_RESPONSE / ESCALATED |
| **Gemini API** | ⏱️ Routed, sender-verified reply | 📥 Subject + new text (quotes stripped, ≤4,000 chars) | 🧭 Invite ID, campaign, deliverables, current offer, last ask. **Never** name, email or max fee | 🤖 Intent(s), fee, explicit yes, fee commitment, exclusivity, ad usage, other terms, opt-out, confidence | 🤖 Schema-bound JSON → Zod → one stricter retry → fee-must-appear-in-text guard. Not final authority | 🗄️ Stored per message; failures escalate, never guess |
| **TypeScript Rules Engine** | ⚙️ Runs in the invitation's locked transaction | 📥 Validated interpretation + deterministic opt-out detector | 🧭 standard_fee, max_fee, counters (launch snapshot) | ⚙️ Opt-out first; never above max; max offered once; clarify once; remind once (`rules/engine.ts`) | ⚙️ **NO LLM AUTHORITY**: pure functions + `assertDecisionSafe()` | ⚙️ Confirm only an explicit yes to a specific fee; else reply, decline or escalate |
| **Resend** | ✉️ Outbox dispatch; `email.received` webhook | 📥 `[INV-ID]` subject, body, Reply-To token, In-Reply-To/References | 🧭 Verified sender, receiving subdomain, svix secret | ✉️ Invite, negotiation, reminder, escalation, summary; idempotency key; daily cap (`email/dispatch.ts`) | — transport only | ✉️ Delivered / bounced / complained events update status; replies resume the invite |
| **GitHub + Vercel** | 🧑 Push | 📥 Source, migrations, tests, docs | 🧭 `.env.example` only | ⏱️ Vercel build; Actions CI + 5-minute tick | — | — not deployed by this build |

## Where the human gate sits

The manager is involved only at the limits of the agent's authority:

- Exclusivity and paid-ad usage (the PDF triggers).
- Other material terms (a defensive extension).
- Fees below standard, while the lower-fee policy is unset.
- Replies the AI could not read safely.
- Delivery failures.

Routine replies never reach the manager. That includes fees within the approved maximum, counteroffers, clarifications and reminders.

## Separation of AI and money

```
creator text ──► Gemini ──► JSON ──► Zod ──► sanitise (fee must appear in text)
                                                   │
             workbook snapshot (standard, max) ──► rules engine ──► assertDecisionSafe ──► SQL (CHECK + trigger) ──► outbox ──► dispatch re-check
```

The approved maximum appears in the rules engine, the database and the dispatcher, but never in the prompt.

## Changes from the supplied map

| Supplied map | Implemented | Why |
|---|---|---|
| Vercel Workflows as orchestrator | Postgres job queue plus free wake-up triggers | Workflow is available on Hobby, but Postgres is already the source of truth; this keeps local and tested behaviour identical (DECISIONS D-T6) |
| SheetJS Community | ExcelJS | The build prompt specifies ExcelJS |
| "Gemini drafts language" | Gemini may draft a single opening sentence, which is filtered. All facts and amounts come from templates | Financial and contractual safety (D-T14) |
