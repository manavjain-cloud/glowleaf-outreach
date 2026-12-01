/** Implemented component map: same six stages and actor rows as the supplied map, traced to code. */
export const STAGES = ["Trigger", "Input", "Context", "Processing", "AI", "Output"] as const;
export type CellKind = "human" | "data" | "context" | "rules" | "ai" | "email" | "db" | "schedule" | "none";
export interface Cell { title: string; text: string; kind: CellKind; code?: string }
export interface Actor { name: string; role: string; cells: Cell[] }

export const ACTORS: Actor[] = [
  { name: "Brand Manager", role: "Human owner / final authority", cells: [
    { title: "Start campaign", text: "Signs in (single manager account) and opens Upload campaign.", kind: "human", code: "app/login, app/(app)/campaigns/new" },
    { title: "Upload", text: "Drops the .xlsx; reviews validation errors or the preview.", kind: "data", code: "components/app/upload-dropzone.tsx" },
    { title: "Owner + policy", text: "Configures currency, timing, lower-fee and subject policies; approves live sending.", kind: "context", code: "app/(app)/settings" },
    { title: "Exception handling", text: "Fixes preflight errors; retries failed emails; reviews only issues outside agent authority.", kind: "human", code: "app/(app)/escalations" },
    { title: "HUMAN REVIEW GATE", text: "Approves, rejects, offers an alternative or declines — with exact terms and a fee ≤ max.", kind: "human", code: "server/escalations/service.ts · decideManager()" },
    { title: "Manager output", text: "One escalation email per invitation; one ‘Creator outreach summary’ per manager.", kind: "email", code: "email/templates.ts" },
  ] },
  { name: "Creator", role: "External human respondent", cells: [
    { title: "Receives invite", text: "Email subject starts with [INV-ID]; Reply-To carries a secret per-invitation token.", kind: "email" },
    { title: "Campaign terms", text: "Sees campaign, deliverables, posting deadline and the standard fee.", kind: "data" },
    { title: "Own context", text: "Own rate card, availability, preferences.", kind: "none" },
    { title: "Replies by email", text: "Accepts, counters, declines, asks, requests terms or opts out — in own words.", kind: "human" },
    { title: "No model", text: "Writes naturally; no template required.", kind: "none" },
    { title: "Response signal", text: "Fee acceptance, counteroffer, special request, opt-out, or silence.", kind: "data" },
  ] },
  { name: "Glowleaf Workbook", role: "Excel source of truth", cells: [
    { title: "File selected", text: "Uploaded to POST /api/campaigns/upload (≤5 MB, .xlsx only).", kind: "data", code: "app/api/campaigns/upload" },
    { title: "Creators sheet", text: "creator_id, name, email, niche, standard_fee, max_fee.", kind: "data" },
    { title: "Invitations sheet", text: "invite_id, creator_id, campaign, deliverables, post_deadline, manager_email.", kind: "data" },
    { title: "Relational join", text: "Invitations joined to Creators by creator_id; every reference checked.", kind: "rules", code: "server/workbook/validate.ts" },
    { title: "No AI", text: "Structured data read directly; formulas never executed.", kind: "none" },
    { title: "Valid input records", text: "One invitation snapshot per row — any error blocks all creator outreach.", kind: "db" },
  ] },
  { name: "Web Application", role: "Next.js 16 · TypeScript · Vercel", cells: [
    { title: "Upload endpoint", text: "Session-checked route handler; proxy.ts gates every page.", kind: "data", code: "proxy.ts" },
    { title: "XLSX + session", text: "Workbook bytes + manager identity (signed httpOnly JWT).", kind: "context", code: "server/auth" },
    { title: "Schema + config", text: "Required columns, types, server-only env (keys never reach the browser).", kind: "context", code: "server/config/env.ts" },
    { title: "Preflight validation", text: "Sheets, columns, blanks, duplicates, links, emails, dates, fee logic.", kind: "rules", code: "workbook/validate.ts" },
    { title: "Server-side call", text: "Gemini called only from server code.", kind: "ai", code: "server/ai/gemini.ts" },
    { title: "Manager UI", text: "Validation errors, live progress, per-invitation status, SLA, reports.", kind: "human" },
  ] },
  { name: "Neon PostgreSQL", role: "System of record · audit trail", cells: [
    { title: "Validation passed", text: "Campaign row exists only after a valid workbook is explicitly launched.", kind: "db", code: "campaigns/service.ts · launchCampaign()" },
    { title: "Records + events", text: "Creators, invitations, messages, AI output, decisions, outbox, jobs.", kind: "db", code: "migrations/001_init.sql" },
    { title: "State context", text: "Opt-outs, thread IDs, fee history, counters, wait versions, timestamps.", kind: "context" },
    { title: "Safe updates", text: "Row locks, unique idempotency keys, CHECK constraints, fee-ceiling trigger.", kind: "rules" },
    { title: "No AI", text: "Database is the system of record, not a reasoning engine.", kind: "none" },
    { title: "Queryable status", text: "Every dashboard figure is a live query.", kind: "db", code: "server/queries.ts" },
  ] },
  { name: "Workflow Orchestrator", role: "Durable Postgres job queue (D-T6)", cells: [
    { title: "Batch accepted", text: "Launch transaction queues one INVITE dispatch per invitation.", kind: "schedule" },
    { title: "One flow / invite", text: "Jobs keyed by invitation id; no campaign-wide AI conversation.", kind: "schedule", code: "workflow/jobs.ts" },
    { title: "Wait policy", text: "Configured waits; max 1 reminder, max 1 clarification, max 1 max-counter.", kind: "context" },
    { title: "Orchestrate", text: "Invite → wait → reply path; or one reminder → second wait → NO_RESPONSE.", kind: "schedule", code: "workflow/processor.ts" },
    { title: "Durable wait + AI call", text: "NO_REPLY_CHECK rows with run_at; CLASSIFY_MESSAGE when a reply arrives. Woken by after(), GitHub Actions (5 min), daily cron, heartbeat, manual.", kind: "schedule" },
    { title: "Final state", text: "Each invitation closes as CONFIRMED, DECLINED, NO_RESPONSE or ESCALATED.", kind: "db" },
  ] },
  { name: "Gemini API", role: "Natural-language understanding", cells: [
    { title: "New reply", text: "Triggered only for a routed, verified creator reply.", kind: "schedule" },
    { title: "Email content", text: "Subject + new text (quoted history stripped, ≤4 000 chars).", kind: "data" },
    { title: "Grounding context", text: "Invite ID, campaign, deliverables, current offer, last ask. Never name, email or max fee.", kind: "context", code: "ai/gemini.ts · buildUserPrompt()" },
    { title: "Structured extraction", text: "Intent(s), fee, explicit yes, fee commitment, exclusivity, ad usage, opt-out, confidence.", kind: "ai", code: "ai/schema.ts" },
    { title: "Gemini free tier", text: "Schema-bound JSON, validated by Zod, one stricter retry, fee-in-text guard. Not final authority.", kind: "ai" },
    { title: "Normalised result", text: "Stored per message; failures route to the manager, never to a guess.", kind: "db" },
  ] },
  { name: "TypeScript Rules Engine", role: "Deterministic policy / safety", cells: [
    { title: "Model result ready", text: "Runs inside the invitation's row-locked transaction.", kind: "rules" },
    { title: "Fields to check", text: "Intent, requested fee, explicit yes, special-term flags, opt-out (also keyword detector).", kind: "data" },
    { title: "Approved limits", text: "standard_fee, max_fee, counters — from the launch snapshot.", kind: "context" },
    { title: "Hard guardrails", text: "Opt-out first; never above max; max offered once; clarify once; remind once.", kind: "rules", code: "rules/engine.ts · decideReply()" },
    { title: "NO LLM AUTHORITY", text: "Pure functions + assertDecisionSafe() before anything is written or sent.", kind: "rules" },
    { title: "Action decision", text: "Confirm only an explicit yes to a specific fee; otherwise reply, decline or escalate.", kind: "rules" },
  ] },
  { name: "Resend Email Service", role: "Outbound + inbound email", cells: [
    { title: "Send / receive", text: "Transactional outbox dispatches; email.received webhook brings replies.", kind: "email", code: "email/dispatch.ts, email/webhook.ts" },
    { title: "Message fields", text: "[INV-ID] subject, body, Reply-To token, In-Reply-To/References.", kind: "data" },
    { title: "Sender + webhook", text: "Verified sender domain, receiving subdomain, svix-signed webhook.", kind: "context" },
    { title: "Email operations", text: "Invite, negotiation, reminder, escalation, summary; idempotency keys; daily cap.", kind: "email" },
    { title: "No AI", text: "Transport only.", kind: "none" },
    { title: "Email / webhook", text: "Delivery, bounce and complaint events update status; replies resume the matching invite.", kind: "email" },
  ] },
  { name: "GitHub + Vercel", role: "Source control · deployment", cells: [
    { title: "Developer push", text: "Commit to the repository.", kind: "human" },
    { title: "Source code", text: "Next.js app, SQL migrations, tests, docs.", kind: "data" },
    { title: "Safe config", text: ".env.example only; secrets live in Vercel env vars.", kind: "context" },
    { title: "Version + build", text: "Vercel builds from GitHub; Actions runs the 5-minute tick.", kind: "schedule", code: ".github/workflows/tick.yml" },
    { title: "No AI", text: "No model call for deployment.", kind: "none" },
    { title: "Deployed version", text: "Not deployed by this build — requires your accounts and approval.", kind: "none" },
  ] },
];
