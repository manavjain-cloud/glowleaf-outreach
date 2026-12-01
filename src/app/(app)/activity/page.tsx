import { getDeps } from "@/server/deps";
import { listEvents } from "@/server/queries";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/app/page-header";
import { Timeline } from "@/components/app/timeline";
import { ProcessNowButton } from "@/components/app/small-forms";

export const metadata = { title: "Activity" };

export default async function ActivityPage() {
  const deps = await getDeps();
  const events = await listEvents(deps, { limit: 300 });
  const audit = await deps.db.query<{ id: number; actor: string; action: string; entity_type: string | null; created_at: Date }>("select id, actor, action, entity_type, created_at from audit_logs order by id desc limit 50");
  return (
    <div className="space-y-8">
      <PageHeader label="Traceability" title="Activity" description="Every upload, validation, email, reply, AI interpretation, rule decision, reminder, escalation and manager decision — newest first." actions={<ProcessNowButton />} />
      <div className="grid gap-3 xl:grid-cols-[1.6fr_1fr]">
        <Card><Timeline events={events} /></Card>
        <Card>
          <div className="gl-label mb-4">Security & admin audit log</div>
          <ul className="space-y-2 text-xs">
            {audit.rows.map((a) => (
              <li key={a.id} className="flex flex-wrap gap-x-2 border-b border-line/60 pb-2">
                <span className="font-mono text-accent">{a.action}</span>
                <span className="text-muted">{a.actor}</span>
                <span className="ml-auto text-muted">{new Date(a.created_at).toISOString().replace("T", " ").slice(0, 16)} UTC</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
