-- Glowleaf creator outreach: initial schema.
-- Runs on Neon (PostgreSQL 16+) and on PGlite (embedded Postgres, local demo/tests).
-- Money is numeric(12,2). All timestamps are timestamptz.

create table app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  text
);

create table creators (
  id            uuid primary key default gen_random_uuid(),
  creator_code  text not null unique,              -- workbook creator_id
  name          text not null,
  email         text not null,
  niche         text,
  standard_fee  numeric(12,2) not null check (standard_fee >= 0),
  max_fee       numeric(12,2) not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (max_fee >= standard_fee)
);
create index creators_email_idx on creators (lower(email));

-- Global opt-out list. Applies across all campaigns, keyed by normalised email.
create table creator_suppressions (
  email                 text primary key check (email = lower(email)),
  reason                text not null,
  source_invitation_id  uuid,
  source_message_id     uuid,
  created_by            text not null default 'system',
  created_at            timestamptz not null default now()
);

create table workbook_uploads (
  id           uuid primary key default gen_random_uuid(),
  filename     text not null,
  size_bytes   integer not null,
  sha256       text not null,
  status       text not null check (status in ('VALID','INVALID')),
  errors       jsonb not null default '[]',
  warnings     jsonb not null default '[]',
  parsed       jsonb,                                -- normalised rows (only when VALID)
  uploaded_by  text not null,
  uploaded_at  timestamptz not null default now()
);

create table campaigns (
  id                          uuid primary key default gen_random_uuid(),
  upload_id                   uuid not null unique references workbook_uploads(id),
  name                        text not null,
  mode                        text not null check (mode in ('DEMO','LIVE')),
  status                      text not null check (status in ('RUNNING','COMPLETED','CANCELLED')),
  -- policy snapshot taken at launch, so later settings changes do not alter a running campaign
  initial_wait_minutes        integer not null check (initial_wait_minutes > 0),
  post_reminder_wait_minutes  integer not null check (post_reminder_wait_minutes > 0),
  summary_target_minutes      integer not null check (summary_target_minutes > 0),
  deal_target_minutes         integer not null check (deal_target_minutes > 0),
  currency                    text,
  timezone                    text not null,
  lower_fee_policy            text not null check (lower_fee_policy in ('ESCALATE','ACCEPT_REQUESTED')),
  escalation_subject_policy   text not null check (escalation_subject_policy in ('ID_FIRST','PDF_LITERAL')),
  confidence_threshold        numeric(3,2) not null,
  created_by                  text not null,
  uploaded_at                 timestamptz not null,
  launched_at                 timestamptz not null default now(),
  all_final_at                timestamptz,
  completed_at                timestamptz
);

create table invitations (
  id                   uuid primary key default gen_random_uuid(),
  campaign_id          uuid not null references campaigns(id) on delete cascade,
  invite_code          text not null,                -- workbook invite_id, e.g. INV-001
  row_number           integer not null,
  creator_id           uuid not null references creators(id),
  -- historical snapshot at launch (changes to the creator master never alter an active negotiation)
  creator_code         text not null,
  creator_name         text not null,
  creator_email        text not null,
  creator_niche        text,
  campaign_name        text not null,
  deliverables         text not null,
  post_deadline        date not null,
  manager_email        text not null,
  standard_fee         numeric(12,2) not null check (standard_fee >= 0),
  max_fee              numeric(12,2) not null,
  -- negotiation state
  status               text not null check (status in (
                         'INVITED','AWAITING_REPLY','NEGOTIATING','AWAITING_CLARIFICATION',
                         'REMINDER_SENT','ESCALATION_PENDING','ESCALATED',
                         'CONFIRMED','DECLINED','NO_RESPONSE')),
  final_status         text check (final_status in ('CONFIRMED','DECLINED','NO_RESPONSE','ESCALATED')),
  final_reason         text,
  offered_fee          numeric(12,2) not null,
  requested_fee        numeric(12,2),
  agreed_fee           numeric(12,2),
  approved_terms       text,
  max_counter_used     boolean not null default false,
  clarification_count  integer not null default 0 check (clarification_count between 0 and 1),
  reminder_count       integer not null default 0 check (reminder_count between 0 and 1),
  negotiation_rounds   integer not null default 0 check (negotiation_rounds >= 0),
  wait_version         integer not null default 0,
  awaiting_since       timestamptz,
  reply_token          text not null unique,
  has_dispatch_error   boolean not null default false,
  last_error           text,
  last_activity_at     timestamptz not null default now(),
  finalized_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (campaign_id, invite_code),
  check (max_fee >= standard_fee),
  check (offered_fee <= max_fee),
  check (agreed_fee is null or agreed_fee <= max_fee),
  check (agreed_fee is null or agreed_fee >= 0),
  -- a fee is agreed if and only if the invitation is CONFIRMED
  check ((final_status is not distinct from 'CONFIRMED') = (agreed_fee is not null)),
  -- terminal internal states always carry the matching final status
  check ((status in ('CONFIRMED','DECLINED','NO_RESPONSE','ESCALATED')) = (final_status is not null)),
  check (final_status is null or final_status = status)
);
create index invitations_campaign_idx on invitations (campaign_id, status);
create index invitations_creator_email_idx on invitations (lower(creator_email));

create table email_threads (
  id               uuid primary key default gen_random_uuid(),
  invitation_id    uuid not null unique references invitations(id) on delete cascade,
  subject_root     text not null,
  root_message_id  text,
  last_inbound_message_id text,
  references_chain text not null default '',
  created_at       timestamptz not null default now()
);

create table email_outbox (
  id                  uuid primary key default gen_random_uuid(),
  idempotency_key     text not null unique,
  mode                text not null check (mode in ('DEMO','LIVE')),
  kind                text not null,
  audience            text not null check (audience in ('CREATOR','MANAGER')),
  campaign_id         uuid references campaigns(id) on delete cascade,
  invitation_id       uuid references invitations(id) on delete cascade,
  to_email            text not null,
  from_email          text not null,
  reply_to            text,
  subject             text not null,
  body_text           text not null,
  headers             jsonb not null default '{}',
  fee_amount          numeric(12,2),
  guard_wait_version  integer,
  expects_reply       boolean not null default false,
  status              text not null default 'PENDING'
                        check (status in ('PENDING','SENDING','SENT','FAILED','SUPPRESSED','BLOCKED','CANCELLED')),
  attempts            integer not null default 0,
  last_error          text,
  provider_id         text,
  rfc_message_id      text not null,
  delivery_status     text,
  sent_at             timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index email_outbox_status_idx on email_outbox (status, created_at);
create index email_outbox_invitation_idx on email_outbox (invitation_id);
create unique index email_outbox_provider_idx on email_outbox (provider_id) where provider_id is not null;

-- Financial guard at the database layer: no email may quote a fee above the invitation's approved maximum.
create or replace function enforce_outbox_fee_ceiling() returns trigger as $$
declare ceiling numeric(12,2);
begin
  if new.fee_amount is not null then
    if new.invitation_id is null then
      raise exception 'fee_amount requires an invitation';
    end if;
    select max_fee into ceiling from invitations where id = new.invitation_id;
    if ceiling is null or new.fee_amount > ceiling then
      raise exception 'FEE_CEILING_VIOLATION: fee % exceeds approved maximum %', new.fee_amount, ceiling;
    end if;
  end if;
  return new;
end;
$$ language plpgsql;

create trigger email_outbox_fee_ceiling
  before insert or update of fee_amount on email_outbox
  for each row execute function enforce_outbox_fee_ceiling();

create table email_messages (
  id                uuid primary key default gen_random_uuid(),
  direction         text not null check (direction in ('OUTBOUND','INBOUND')),
  kind              text not null,
  mode              text not null check (mode in ('DEMO','LIVE')),
  simulated         boolean not null default false,
  campaign_id       uuid references campaigns(id) on delete cascade,
  invitation_id     uuid references invitations(id) on delete cascade,
  outbox_id         uuid references email_outbox(id),
  from_email        text not null,
  to_email          text not null,
  subject           text not null,
  body_text         text not null,
  rfc_message_id    text,
  in_reply_to       text,
  references_header text,
  provider_id       text,
  routing_status    text check (routing_status in ('ROUTED','UNROUTED','SENDER_MISMATCH')),
  routing_note      text,
  processed_at      timestamptz,
  process_result    text,
  created_at        timestamptz not null default now()
);
create unique index email_messages_inbound_provider_idx on email_messages (provider_id) where direction = 'INBOUND' and provider_id is not null;
create index email_messages_invitation_idx on email_messages (invitation_id, created_at);
create index email_messages_rfc_idx on email_messages (rfc_message_id);

create table ai_classifications (
  id             uuid primary key default gen_random_uuid(),
  message_id     uuid not null unique references email_messages(id) on delete cascade,
  invitation_id  uuid not null references invitations(id) on delete cascade,
  provider       text not null,          -- gemini | mock | deterministic
  model          text,
  ok             boolean not null,
  output         jsonb,
  error          text,
  attempts       integer not null default 1,
  latency_ms     integer,
  created_at     timestamptz not null default now()
);

create table manager_escalations (
  id                    uuid primary key default gen_random_uuid(),
  invitation_id         uuid not null references invitations(id) on delete cascade,
  campaign_id           uuid not null references campaigns(id) on delete cascade,
  trigger_message_id    uuid unique references email_messages(id),
  idempotency_key       text not null unique,
  reasons               jsonb not null,           -- ["EXCLUSIVITY","PAID_AD_USAGE",...]
  creator_request       text not null,            -- exact creator wording
  requested_fee         numeric(12,2),
  creator_accepted_fee  numeric(12,2),
  ai_summary            text,
  manager_email         text not null,
  status                text not null default 'PENDING' check (status in ('PENDING','RESOLVED')),
  outbox_id             uuid references email_outbox(id),
  notified_at           timestamptz,
  created_at            timestamptz not null default now(),
  resolved_at           timestamptz
);
create index manager_escalations_status_idx on manager_escalations (status, created_at);

create table manager_decisions (
  id               uuid primary key default gen_random_uuid(),
  escalation_id    uuid not null unique references manager_escalations(id) on delete cascade,
  invitation_id    uuid not null references invitations(id) on delete cascade,
  decision         text not null check (decision in ('APPROVE_TERMS','REJECT_TERMS','ALTERNATIVE','DECLINE_COLLABORATION')),
  approved_terms   text,
  fee              numeric(12,2),
  notes            text,
  decided_by       text not null,
  previous_status  text not null,
  new_status       text not null,
  created_at       timestamptz not null default now(),
  check (decision not in ('APPROVE_TERMS','ALTERNATIVE') or (approved_terms is not null and length(trim(approved_terms)) > 0)),
  check (decision = 'DECLINE_COLLABORATION' or fee is not null)
);

create table escalation_notes (
  id             uuid primary key default gen_random_uuid(),
  escalation_id  uuid not null references manager_escalations(id) on delete cascade,
  note           text not null,
  author         text not null,
  created_at     timestamptz not null default now()
);

create table workflow_jobs (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in ('DISPATCH_EMAIL','CLASSIFY_MESSAGE','NO_REPLY_CHECK')),
  idempotency_key  text not null unique,
  campaign_id      uuid references campaigns(id) on delete cascade,
  invitation_id    uuid references invitations(id) on delete cascade,
  payload          jsonb not null default '{}',
  run_at           timestamptz not null default now(),
  status           text not null default 'PENDING'
                     check (status in ('PENDING','RUNNING','DONE','FAILED','CANCELLED','SKIPPED')),
  attempts         integer not null default 0,
  max_attempts     integer not null default 5,
  last_error       text,
  locked_until     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  finished_at      timestamptz
);
create index workflow_jobs_due_idx on workflow_jobs (status, run_at);
create index workflow_jobs_invitation_idx on workflow_jobs (invitation_id, kind, status);

create table webhook_events (
  id           text primary key,                 -- svix-id
  type         text not null,
  payload      jsonb not null,
  status       text not null default 'RECEIVED' check (status in ('RECEIVED','PROCESSED','IGNORED','FAILED')),
  note         text,
  received_at  timestamptz not null default now(),
  processed_at timestamptz
);

create table campaign_summaries (
  id             uuid primary key default gen_random_uuid(),
  campaign_id    uuid not null references campaigns(id) on delete cascade,
  manager_email  text not null,
  lines          jsonb not null,
  body_text      text not null,
  outbox_id      uuid references email_outbox(id),
  created_at     timestamptz not null default now(),
  sent_at        timestamptz,
  unique (campaign_id, manager_email)
);

create table workflow_events (
  id             bigserial primary key,
  campaign_id    uuid references campaigns(id) on delete cascade,
  invitation_id  uuid references invitations(id) on delete cascade,
  event_type     text not null,
  from_status    text,
  to_status      text,
  rule_id        text,
  actor          text not null default 'system',
  details        jsonb not null default '{}',
  created_at     timestamptz not null default now()
);
create index workflow_events_invitation_idx on workflow_events (invitation_id, id);
create index workflow_events_campaign_idx on workflow_events (campaign_id, id);
create index workflow_events_created_idx on workflow_events (created_at desc);

create table audit_logs (
  id           bigserial primary key,
  actor        text not null,
  action       text not null,
  entity_type  text,
  entity_id    text,
  details      jsonb not null default '{}',
  ip           text,
  created_at   timestamptz not null default now()
);
create index audit_logs_created_idx on audit_logs (created_at desc);

create table login_attempts (
  id          bigserial primary key,
  key         text not null,
  success     boolean not null,
  created_at  timestamptz not null default now()
);
create index login_attempts_key_idx on login_attempts (key, created_at);
