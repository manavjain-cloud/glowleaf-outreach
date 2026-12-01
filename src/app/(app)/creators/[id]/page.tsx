import Link from "next/link";
import { notFound } from "next/navigation";
import { getDeps } from "@/server/deps";
import { listCreatorInvitations, listCreators } from "@/server/queries";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, Td, Th } from "@/components/ui/table";
import { PageHeader } from "@/components/app/page-header";
import { Metric } from "@/components/app/metric";
import { ModeBadge, StatusBadge } from "@/components/app/status-badge";
import { fmtDate, fmtDateTime, fmtFee } from "@/lib/utils";

export const metadata = { title: "Creator" };

export default async function CreatorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const deps = await getDeps();
  const [creator] = await listCreators(deps, id);
  if (!creator) notFound();
  const invitations = await listCreatorInvitations(deps, id);
  const msgs = await deps.db.query<{ n: number }>("select count(*)::int as n from email_messages m join invitations i on i.id = m.invitation_id where i.creator_id = $1", [id]);
  return (
    <div className="space-y-8">
      <PageHeader label={`Creator ${creator.code}`} title={creator.name} description={<span className="flex flex-wrap items-center gap-2">{creator.email} · {creator.niche ?? "no niche"} {creator.suppressed ? <Badge tone="red">Opted out {fmtDateTime(creator.suppressed.at)}</Badge> : <Badge tone="green">Contactable</Badge>}</span>} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Metric label="Standard fee" value={fmtFee(creator.standardFee)} hint="Current master record" />
        <Metric label="Approved max" value={fmtFee(creator.maxFee)} />
        <Metric label="Invitations" value={creator.invitations} />
        <Metric label="Confirmed" value={creator.confirmed} tone="green" />
        <Metric label="Emails exchanged" value={msgs.rows[0].n} />
      </div>
      <Card>
        <CardHeader label="Campaign participation" title="Negotiation history" />
        <Table>
          <thead><tr><Th>Invite</Th><Th>Campaign</Th><Th>Mode</Th><Th>Deadline</Th><Th className="text-right">Offered</Th><Th className="text-right">Agreed</Th><Th>Status</Th><Th>Last activity</Th></tr></thead>
          <tbody>
            {invitations.map((i) => (
              <tr key={i.id}>
                <Td className="font-mono text-xs"><Link className="gl-link" href={`/invitations/${i.id}`}>{i.inviteCode}</Link></Td>
                <Td><Link className="hover:underline" href={`/campaigns/${i.campaignId}`}>{i.campaignName}</Link></Td>
                <Td><ModeBadge mode={i.campaignMode} /></Td>
                <Td className="gl-num text-xs">{fmtDate(i.postDeadline)}</Td>
                <Td className="gl-num text-right">{fmtFee(i.offeredFee)}</Td>
                <Td className="gl-num text-right text-lime">{fmtFee(i.agreedFee)}</Td>
                <Td><StatusBadge status={i.status} /></Td>
                <Td className="text-xs text-muted">{fmtDateTime(i.lastActivityAt)}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
        <p className="mt-4 text-xs text-muted">Open an invitation to read its complete email thread, AI interpretation and the rules applied.</p>
      </Card>
    </div>
  );
}
