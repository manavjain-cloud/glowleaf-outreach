import Link from "next/link";
import { Download } from "lucide-react";
import { getDeps } from "@/server/deps";
import { finalCount, listCampaigns } from "@/server/queries";
import { buildSummaryLines, loadSummaryRows } from "@/server/workflow/summaries";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { ModeBadge } from "@/components/app/status-badge";
import { CopyButton } from "@/components/app/copy-button";
import { fmtDateTime, fmtDuration, fmtFee } from "@/lib/utils";

export const metadata = { title: "Reports" };

export default async function ReportsPage() {
  const deps = await getDeps();
  const campaigns = await listCampaigns(deps);
  const blocks = await Promise.all(campaigns.map(async (c) => ({ c, lines: buildSummaryLines(await loadSummaryRows(deps.db, c.id)) })));
  return (
    <div className="space-y-8">
      <PageHeader label="Reporting" title="Reports" description="The exact summary lines (one per invitation: ID | STATUS | fee or -) plus full CSV / XLSX exports." />
      {blocks.length === 0 && <EmptyState title="No campaigns yet" />}
      <div className="space-y-4">
        {blocks.map(({ c, lines }) => {
          const complete = c.counts.open === 0;
          return (
            <Card key={c.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="gl-label">{fmtDateTime(c.uploadedAt, c.timezone)}</div>
                  <Link href={`/campaigns/${c.id}`} className="gl-heading mt-1 block text-xl hover:underline">{c.name}</Link>
                  <div className="mt-2 flex flex-wrap items-center gap-2"><ModeBadge mode={c.mode} />{complete ? <Badge tone="green">All accounted for</Badge> : <Badge tone="amber">{c.counts.open} in progress — not final</Badge>}{c.summariesSent > 0 && <Badge tone="leaf">Summary emailed</Badge>}</div>
                </div>
                <div className="text-right text-sm text-muted">
                  <div>{finalCount(c.counts)}/{c.counts.total} final · confirmed fees {fmtFee(c.confirmedFees, c.currency)}</div>
                  <div>Upload → all accounted: {c.allFinalAt ? fmtDuration((c.allFinalAt.getTime() - c.uploadedAt.getTime()) / 60000) : "—"}</div>
                </div>
              </div>
              <pre className="mt-4 overflow-x-auto rounded-xl border border-line bg-bg/70 p-4 font-mono text-[13px] leading-6 text-lime">{lines.join("\n")}</pre>
              {!complete && <p className="mt-2 text-xs text-amber">Lines marked PENDING are still in progress; the emailed summary is only sent once none remain.</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                <CopyButton text={lines.join("\n")} />
                <Button asChild size="sm"><a href={`/api/reports/${c.id}?format=txt`}><Download /> Summary .txt</a></Button>
                <Button asChild size="sm"><a href={`/api/reports/${c.id}?format=csv`}><Download /> CSV</a></Button>
                <Button asChild size="sm"><a href={`/api/reports/${c.id}?format=xlsx`}><Download /> XLSX</a></Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
