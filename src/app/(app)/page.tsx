import Link from "next/link";
import { ArrowRight, Upload } from "lucide-react";
import { getDeps } from "@/server/deps";
import { getOverview, listCampaigns } from "@/server/queries";
import { Button } from "@/components/ui/button";
import { Metric } from "@/components/app/metric";
import { CampaignCardView } from "@/components/app/campaign-card";
import { EmptyState } from "@/components/app/page-header";
import { Prism } from "@/components/app/prism-hero";
import { fmtDuration, fmtFee } from "@/lib/utils";

export const metadata = { title: "Overview" };

export default async function Overview({ searchParams }: { searchParams: Promise<{ scope?: string }> }) {
  const deps = await getDeps();
  const sp = await searchParams;
  const scope = sp.scope === "live" ? "LIVE" : sp.scope === "demo" ? "DEMO" : deps.env.demoMode ? "DEMO" : "LIVE";
  const [m, campaigns] = await Promise.all([getOverview(deps, scope), listCampaigns(deps, { limit: 50 })]);
  const scoped = campaigns.filter((c) => c.mode === scope).slice(0, 7);
  const now = deps.now();
  const c = m.counts;
  return (
    <div className="space-y-14">
      <section className="relative grid items-center gap-8 overflow-hidden rounded-[28px] border border-line bg-surface/40 px-5 py-10 sm:px-10 sm:py-14 lg:grid-cols-[1.4fr_1fr]">
        <div className="pointer-events-none absolute -right-20 -top-24 h-80 w-80 rounded-full bg-leaf/25 blur-[120px]" aria-hidden />
        <div className="relative min-w-0">
          <div className="gl-label text-accent">Glowleaf · Brand manager</div>
          <h1 className="gl-display mt-4 text-[9.5vw] sm:text-6xl xl:text-7xl">Creator<br />Partnerships</h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-muted">Your creator outreach, negotiation and campaign tracking in one place.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild variant="primary" size="lg"><Link href="/campaigns/new"><Upload /> Upload campaign</Link></Button>
            <Button asChild size="lg"><Link href="/campaigns">View campaigns <ArrowRight /></Link></Button>
          </div>
        </div>
        <div className="relative hidden h-[36vh] items-center justify-center lg:flex">
          <Prism compact />
        </div>
      </section>

      <section>
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="gl-label">Performance</div>
            <h2 className="gl-heading mt-1.5 text-2xl">{scope === "DEMO" ? "Demo campaigns — simulated results" : "Live campaigns"}</h2>
          </div>
          <div className="flex rounded-full border border-line p-1 text-[11px] font-bold uppercase tracking-[0.16em]">
            <Link href="/?scope=live" className={`rounded-full px-3.5 py-1.5 ${scope === "LIVE" ? "bg-white/10 text-fg" : "text-muted"}`}>Live</Link>
            <Link href="/?scope=demo" className={`rounded-full px-3.5 py-1.5 ${scope === "DEMO" ? "bg-white/10 text-fg" : "text-muted"}`}>Demo</Link>
          </div>
        </div>
        {scope === "DEMO" && (
          <p className="mb-5 rounded-xl border border-info/30 bg-info/5 px-4 py-3 text-xs text-info">
            These figures come from demo campaigns with simulated creator replies. They are not real campaign outcomes.
          </p>
        )}
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Metric label="Campaigns" value={m.campaigns} />
          <Metric label="Invitations" value={c.total} hint={c.open ? `${c.open} in progress` : undefined} />
          <Metric label="Confirmed" value={c.confirmed} tone="green" />
          <Metric label="Declined" value={c.declined} tone="red" />
          <Metric label="No response" value={c.noResponse} />
          <Metric label="Escalated" value={c.escalated} tone="amber" hint={c.escalationPending ? `${c.escalationPending} being escalated` : undefined} />
        </div>
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <Metric label="Avg. upload → all accounted" value={fmtDuration(m.avgProcessingMinutes)} hint="Baseline before the agent: ~9 days per campaign" />
          <Metric label="Confirmed creator fees" value={fmtFee(m.confirmedFees)} hint="Sum of agreed fees (currency per campaign)" tone="green" />
          <Metric label="Approved budget exposure" value={fmtFee(m.approvedExposure)} hint={`Sum of approved maximums · standard ${fmtFee(m.standardExposure)}`} />
          <Metric label="Deals above approved max" value={m.overMaxDeals} hint="Enforced in code and by database constraint" tone={m.overMaxDeals ? "red" : "green"} />
        </div>
      </section>

      <section>
        <div className="mb-5 flex items-end justify-between">
          <div>
            <div className="gl-label">Recent</div>
            <h2 className="gl-heading mt-1.5 text-2xl">Campaigns</h2>
          </div>
          <Link href="/campaigns" className="gl-link text-sm">All campaigns</Link>
        </div>
        {scoped.length === 0 ? (
          <EmptyState title={`No ${scope === "DEMO" ? "demo" : "live"} campaigns yet`}>
            Upload the campaign workbook to validate it and launch outreach. {scope === "DEMO" ? "Demo campaigns never send real email." : ""}
          </EmptyState>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {scoped.map((cc, i) => (
              <div key={cc.id} className={`min-w-0 ${i === 0 ? "md:col-span-2" : ""}`}>
                <CampaignCardView c={cc} now={now} featured={i === 0} />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
