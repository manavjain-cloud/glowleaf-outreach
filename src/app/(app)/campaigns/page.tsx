import Link from "next/link";
import { Upload } from "lucide-react";
import { getDeps } from "@/server/deps";
import { listCampaigns, listUploads } from "@/server/queries";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CampaignCardView } from "@/components/app/campaign-card";
import { EmptyState, PageHeader } from "@/components/app/page-header";
import { fmtDateTime } from "@/lib/utils";

export const metadata = { title: "Campaigns" };

export default async function CampaignsPage() {
  const deps = await getDeps();
  const [campaigns, uploads] = await Promise.all([listCampaigns(deps), listUploads(deps)]);
  const pendingUploads = uploads.filter((u) => !u.campaign_id);
  const now = deps.now();
  return (
    <div className="space-y-12">
      <PageHeader label="Campaigns" title="All campaigns" description="Every uploaded batch, its invitations and where each one stands." actions={<Button asChild variant="primary"><Link href="/campaigns/new"><Upload /> Upload campaign</Link></Button>} />
      {campaigns.length === 0 ? (
        <EmptyState title="No campaigns launched yet">Upload a workbook, review the validation preview, then launch.</EmptyState>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{campaigns.map((c) => <CampaignCardView key={c.id} c={c} now={now} />)}</div>
      )}
      {pendingUploads.length > 0 && (
        <section>
          <div className="gl-label mb-3">Uploads not launched</div>
          <div className="gl-card divide-y divide-line p-0">
            {pendingUploads.map((u) => (
              <Link key={u.id} href={`/campaigns/new?upload=${u.id}`} className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-white/[0.03]">
                <span className="truncate text-sm">{u.filename}</span>
                <span className="flex items-center gap-3 text-xs text-muted">
                  {fmtDateTime(u.uploaded_at)}
                  {u.status === "VALID" ? <Badge tone="green">Valid · ready</Badge> : <Badge tone="red">{u.errors.length} error(s)</Badge>}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
