import type { Queryable } from "../db/adapter";

export async function audit(
  q: Queryable,
  entry: { actor: string; action: string; entityType?: string; entityId?: string | null; details?: unknown; ip?: string | null },
): Promise<void> {
  await q.query(
    "insert into audit_logs (actor, action, entity_type, entity_id, details, ip) values ($1,$2,$3,$4,$5,$6)",
    [entry.actor, entry.action, entry.entityType ?? null, entry.entityId ?? null, JSON.stringify(entry.details ?? {}), entry.ip ?? null],
  );
}

export async function recordEvent(
  q: Queryable,
  e: {
    campaignId?: string | null;
    invitationId?: string | null;
    type: string;
    fromStatus?: string | null;
    toStatus?: string | null;
    ruleId?: string | null;
    actor?: string;
    details?: unknown;
    at?: Date;
  },
): Promise<void> {
  await q.query(
    `insert into workflow_events (campaign_id, invitation_id, event_type, from_status, to_status, rule_id, actor, details, created_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      e.campaignId ?? null,
      e.invitationId ?? null,
      e.type,
      e.fromStatus ?? null,
      e.toStatus ?? null,
      e.ruleId ?? null,
      e.actor ?? "system",
      JSON.stringify(e.details ?? {}),
      e.at ?? new Date(),
    ],
  );
}
