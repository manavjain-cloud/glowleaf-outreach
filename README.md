# Glowleaf · AI Creator Outreach & Negotiation Agent

The brand manager uploads one Excel workbook. The app does the rest:

1. It validates the whole file. If anything is wrong, nothing is sent to anyone.
2. It emails every creator their standard fee.
3. It reads replies in natural language with **Gemini**.
4. It negotiates strictly inside the approved fees, using a **deterministic TypeScript rules engine**.
5. It sends one reminder to silent creators, and asks for clarification once.
6. It escalates exclusivity, paid-ad usage and other uncovered terms to the manager.
7. It sends one `Creator outreach summary` once every invitation is accounted for.

> **Gemini interprets. The rules engine decides.** The model only returns schema-validated JSON. It never sends
> email, writes data, or sees the approved maximum fee. Every fee is checked in code, and again by a
> database trigger, before any email can exist.

Governing spec: `MESA_T2_Mid-term_Build_GlowleafSkincare.pdf` (see [SOURCE_ANALYSIS.md](SOURCE_ANALYSIS.md)).
Rules, ambiguities and assumptions are in [DECISIONS.md](DECISIONS.md). The other docs:

- [COMPONENT_MAP.md](COMPONENT_MAP.md)
- [NINE_CHECKS.md](NINE_CHECKS.md)
- [TEST_PLAN.md](TEST_PLAN.md)

---

## Stack (free tiers / open source only)

| Layer | Technology |
|---|---|
| App + API | Next.js 16 (App Router, Server Components, Server Actions, Route Handlers), TypeScript, React 19 |
| UI | Tailwind CSS v4; shadcn/ui-style components on Radix (`radix-ui`); Lucide icons; Geist font (OFL); Sonner toasts |
| Forms / validation | React Hook Form + Zod (forms, AI output, settings) |
| Database | **Neon PostgreSQL** via `pg`. Local demo and tests use **PGlite** (embedded Postgres). Plain SQL migrations. |
| AI | **Gemini Developer API** (REST `generateContent` + JSON response schema). The model comes from the `GEMINI_MODEL` env var. |
| Email | **Resend**: sending with idempotency keys, inbound through `email.received`, svix-verified webhooks |
| Excel | ExcelJS (formulas are never executed) |
| Scheduling | Durable Postgres job queue. It is woken by request `after()`, a GitHub Actions 5-minute tick, a Vercel daily cron, a dashboard heartbeat, or a manual button. |
| Auth | **Login is off** in production and locally (owner's choice). Optional modes: `AUTH_MODE=google` (Continue with Google via Neon Managed Better Auth, allowlist `ADMIN_EMAIL` + `ALLOWED_EMAILS`) or `AUTH_MODE=password`. With it off (owner's choice): anyone with the link has full access. Set `REQUIRE_LOGIN=true` to enable the single manager login (env scrypt hash + `jose` JWT cookie, no registration). Turn it on before enabling live email. |
| Tests | Vitest (unit + integration on real SQL) and Playwright (end-to-end) |

Every dependency is MIT, ISC, Apache-2.0 or OFL. No paid API or service is used.

## Architecture

The app is a modular monolith. Each service boundary is a folder under `src/server/`:

```
workbook/     parse + all-or-nothing preflight validation
rules/        engine.ts (pure decisions + invariants), fees.ts, optout.ts
ai/           schema.ts (Zod), gemini.ts, mock.ts (labelled demo/test classifier)
email/        templates.ts, outbox.ts (transactional outbox), dispatch.ts (guards + send), webhook.ts, transport.ts
workflow/     jobs.ts (queue), processor.ts, inbound.ts (routing + classify), apply.ts (persist a decision), summaries.ts
campaigns/    upload, preview, launch
escalations/  manager decisions, notes, manual escalation, bounce escalation
demo/         simulator — enters the SAME pipeline as real webhooks
auth/ settings/ audit/ queries.ts readiness.ts
```

The flow for each invitation (never one AI conversation per campaign):

```
upload → validate (any error ⇒ stop) → launch: snapshot + INVITE in outbox ─► dispatch (guards) ─► timer
reply ─► webhook (svix) ─► route by reply token + sender check ─► Gemini JSON ─► Zod + guards
      ─► rules engine (row lock) ─► state + email/escalation in one transaction ─► dispatch
silence ─► NO_REPLY_CHECK ─► one reminder ─► NO_RESPONSE
all four-status final ─► one summary per manager (unique) ─► campaign COMPLETED
```

## Run locally: demo mode, no accounts needed

Requirements: Node ≥ 22 (tested on Node 24).

```powershell
npm install
```

```powershell
npm run setup:local
```

`setup:local` writes `.env.local` in demo mode with an embedded database. It prints a generated manager password once, in your terminal.

```powershell
npm run dev
```

Open http://localhost:3000. The login is off by default (set `REQUIRE_LOGIN=true` to require it). Then:

1. Go to **Settings** and set the two waits. They are required, and nothing is assumed: for example, 50 and 50 minutes keeps a silent creator inside the 2-hour summary target.
2. Go to **Upload campaign** and drop `fixtures/Glowleaf_Input_Template.xlsx` (an unmodified copy of the supplied template).
3. Review the preview and choose **Launch demo campaign**.
4. On the campaign page, use **Simulate a creator reply** (13 scenarios or your own wording) and **Demo: skip waiting time**.

### Demo mode vs live mode

| | Demo (default) | Live |
|---|---|---|
| Email | Simulated transport only; never touches Resend | Resend |
| Replies | Simulator, through the same ingest → AI → rules → outbox path | `email.received` webhook |
| AI | Gemini if configured, else the **labelled mock classifier** | Gemini only (no fallback) |
| Requirements | Timing configured | All of: `DEMO_MODE=false`, `LIVE_EMAIL_ENABLED=true`, Settings approval, every readiness check green, Gemini data acknowledgement, currency, no placeholder addresses, typed `SEND n` at launch |

The mode is fixed per campaign at launch. Demo results are labelled "simulated" everywhere and are kept out of the live metrics.

## Environment variables

See [.env.example](.env.example). Every value there is a placeholder, so never commit real ones.

| Variable | Needed for | Where it is used |
|---|---|---|
| `DATABASE_URL` | Neon (production) | `src/server/db/adapter.ts`. Leave it empty to use embedded PGlite (local only; refused on Vercel). |
| `REQUIRE_LOGIN` | Optional login | `true` turns the manager login on; anything else leaves the app open |
| `AUTH_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD_HASH` | Sign-in (when enabled) | `src/server/auth/*`. `ADMIN_EMAIL` also labels actions when login is off. Generate the hash with `npm run hash-password` (input is hidden). |
| `CRON_SECRET` | 5-minute scheduler | `/api/jobs/tick` (Bearer) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | AI | `src/server/ai/gemini.ts`. **Settings → Test Gemini** lists the models your key can use. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_INBOUND_DOMAIN`, `RESEND_WEBHOOK_SECRET` | Live email | `src/server/email/*` |
| `FEE_CURRENCY` | Live email | Default for the Settings value (ISO code, e.g. `INR`) |
| `DEMO_MODE`, `LIVE_EMAIL_ENABLED` | Safety switches | Default to `true` and `false` |
| `APP_URL` | Links in emails | `https://…` in production |

## Integrations: credentials to obtain later

- **Neon**:
  1. Create a free project.
  2. Copy the *pooled* connection string into `DATABASE_URL`.
  3. Run `npm run db:migrate`.
- **Gemini**:
  1. Create an API key in Google AI Studio.
  2. Set `GEMINI_API_KEY` and choose `GEMINI_MODEL` from the models listed by **Settings → Test Gemini**. Free-tier limits are per project and shown in AI Studio.
  3. In Settings, acknowledge the free-tier data terms.
- **Resend**:
  1. Verify a sending domain and set `RESEND_FROM_EMAIL`.
  2. Add a **separate receiving subdomain** (e.g. `reply.yourdomain.com`). Enable Receiving there and publish the MX record Resend shows, so your existing mail is untouched. Set `RESEND_INBOUND_DOMAIN`.
  3. Create a webhook for `email.received`, `email.delivered`, `email.bounced` and `email.complained` pointing to `https://<app>/api/webhooks/resend`. Put its signing secret in `RESEND_WEBHOOK_SECRET`.
  4. Remember that the free plan allows 100 emails a day and 3,000 a month, and received mail counts too. The app's daily cap defaults to 80.

## Deploying (GitHub + Vercel)

Nothing has been deployed or pushed by this build.

1. Push this folder to a GitHub repository. `.gitignore` already excludes `.env*` except `.env.example`, `.data/` and test output.
2. Import the repository in Vercel and set the environment variables for Production.
3. Run `npm run db:migrate` against Neon, with `DATABASE_URL` set locally.
4. `.github/workflows/tick.yml` calls `/api/jobs/tick` every 5 minutes using GitHub's OIDC token, so no GitHub secret is needed (set `TICK_GITHUB_REPO` if you fork the repo). `vercel.json` adds a once-a-day Vercel cron as a safety net.
5. Check **Settings → Integration & readiness** until every live check is green, then approve live sending.

**Vercel Hobby is for non-commercial use only.** A commercial Glowleaf deployment needs a paid Vercel plan, which this build does not assume.

## Commands

| Command | |
|---|---|
| `npm run dev` | Dev server (uses `.env.local`) |
| `npm test` | Vitest: unit + integration (embedded Postgres, mocked Gemini and Resend) |
| `npm run test:e2e` | Playwright against a throwaway server on port 3100 (fresh DB, test-only account in `e2e/test-env.ts`). Uses installed Chrome by default; set `PW_CHANNEL=` to use Playwright's Chromium. |
| `npm run typecheck` / `npm run lint` / `npm run build` | Static checks / production build |
| `npm run db:migrate` | Apply SQL migrations to `DATABASE_URL` |
| `npm run hash-password` | Produce `ADMIN_PASSWORD_HASH` |

## Troubleshooting

- **`npm.ps1 cannot be loaded because running scripts is disabled`** (Windows PowerShell): run `npm.cmd …` instead of `npm …`, or `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- **"Sign-in is not configured"** (only when `REQUIRE_LOGIN=true`): run `npm run setup:local`, or set `AUTH_SECRET` (≥32 chars), `ADMIN_EMAIL` and `ADMIN_PASSWORD_HASH`.
- **Launch button disabled**: the reasons are listed under it. The usual one is that timing is not configured.
- **Reminders late in production**: the 5-minute GitHub Actions tick is not running. Check the repository secrets. GitHub can delay schedules and disables them after 60 days without activity. The status pill turns amber when actions are overdue, and **Process due actions** runs them immediately.
- **Replies not arriving**: check the MX record on the receiving subdomain, the webhook URL and secret, and **Escalations → Unrouted replies**. Replies from a sender other than the invited creator are quarantined there.
- **Gemini errors**: run **Settings → Test Gemini**. An unavailable model or a quota problem never causes a guess; the reply is escalated to you.
- **`DATABASE_URL must point to Neon` on Vercel**: the embedded database is local-only by design.

## Sending through Gmail (no domain needed)

1. Turn on 2-Step Verification on the Google account and create an app password at https://myaccount.google.com/apppasswords.
2. Set `GMAIL_USER` and `GMAIL_APP_PASSWORD` in Vercel (Environment Variables) and redeploy.
3. In the app: **Settings → Test Gmail**. It emails the connected address.
4. Live sending still needs `DEMO_MODE=false`, `LIVE_EMAIL_ENABLED=true`, approval in Settings and the typed confirmation at launch.
