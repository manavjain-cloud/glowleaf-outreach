import Link from "next/link";
import { getDeps } from "@/server/deps";
import { listCreators, listSuppressions } from "@/server/queries";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, Td, Th } from "@/components/ui/table";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { SuppressionForm } from "@/components/app/suppression-form";
import { fmtDateTime, fmtFee, humanize } from "@/lib/utils";

export const metadata = { title: "Creators" };

export default async function CreatorsPage() {
  const deps = await getDeps();
  const [creators, suppressions] = await Promise.all([listCreators(deps), listSuppressions(deps)]);
  return (
    <div className="space-y-8">
      <PageHeader label="Roster" title="Creators" description="Master records are refreshed from each launched workbook. Active negotiations always use the snapshot taken at launch." />
      <Card>
        <CardHeader label="Creators" title={`${creators.length} creator${creators.length === 1 ? "" : "s"}`} />
        {creators.length === 0 ? <EmptyState title="No creators yet">Creators appear here once a campaign is launched.</EmptyState> : (
          <Table>
            <thead><tr><Th>ID</Th><Th>Creator</Th><Th>Niche</Th><Th className="text-right">Standard</Th><Th className="text-right">Max</Th><Th className="text-right">Invitations</Th><Th className="text-right">Confirmed</Th><Th className="text-right">Avg agreed</Th><Th>Status</Th></tr></thead>
            <tbody>
              {creators.map((c) => (
                <tr key={c.id} className="hover:bg-white/[0.02]">
                  <Td className="font-mono text-xs"><Link className="gl-link" href={`/creators/${c.id}`}>{c.code}</Link></Td>
                  <Td><div className="font-medium">{c.name}</div><div className="text-xs text-muted">{c.email}</div></Td>
                  <Td className="text-muted">{c.niche ?? "—"}</Td>
                  <Td className="gl-num text-right">{fmtFee(c.standardFee)}</Td>
                  <Td className="gl-num text-right">{fmtFee(c.maxFee)}</Td>
                  <Td className="gl-num text-right">{c.invitations}</Td>
                  <Td className="gl-num text-right">{c.confirmed}</Td>
                  <Td className="gl-num text-right">{fmtFee(c.avgAgreed)}</Td>
                  <Td>{c.suppressed ? <Badge tone="red">Opted out</Badge> : <Badge tone="green">Contactable</Badge>}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <Card>
        <CardHeader label="Global suppression list" title="Never email these addresses" />
        <p className="mb-4 text-sm text-muted">Opt-outs apply across every current and future campaign and are checked again immediately before every send. They cannot be removed from the app.</p>
        <SuppressionForm />
        <ul className="mt-5 divide-y divide-line">
          {suppressions.map((s) => (
            <li key={s.email} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <span>{s.email}</span>
              <span className="text-xs text-muted">{humanize(s.reason)} · {s.created_by} · {fmtDateTime(s.created_at)}</span>
            </li>
          ))}
          {suppressions.length === 0 && <li className="py-3 text-sm text-muted">No opt-outs recorded.</li>}
        </ul>
      </Card>
    </div>
  );
}
