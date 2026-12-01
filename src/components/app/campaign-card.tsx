import Link from "next/link";
import type { CampaignCard as Card } from "@/server/queries";
import { finalCount } from "@/server/queries";
import { ModeBadge } from "./status-badge";
import { ProgressBar } from "./metric";
import { SlaBadge, slaState } from "./sla";
import { fmtDateTime } from "@/lib/utils";

export function CampaignCardView({ c, now, featured = false }: { c: Card; now: Date; featured?: boolean }) {
  const done = finalCount(c.counts);
  const sla = slaState(c.uploadedAt, c.summaryTargetMinutes, c.allFinalAt, now);
  return (
    <Link href={`/campaigns/${c.id}`} className={`gl-card group block min-w-0 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-line-strong ${featured ? "gl-glow sm:p-7" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-full">
          <div className="gl-label">{fmtDateTime(c.uploadedAt, c.timezone)} · {c.creators} creator{c.creators === 1 ? "" : "s"}</div>
          <h3 className={`gl-heading mt-2 truncate ${featured ? "text-2xl sm:text-3xl" : "text-lg"}`}>{c.name}</h3>
        </div>
        <ModeBadge mode={c.mode} />
      </div>
      <div className="mt-5 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
        {[
          ["Confirmed", c.counts.confirmed, "text-lime"],
          ["Declined", c.counts.declined, "text-danger"],
          ["No reply", c.counts.noResponse, "text-muted"],
          ["Escalated", c.counts.escalated, "text-amber"],
        ].map(([l, v, cls]) => (
          <div key={l as string} className="rounded-xl border border-line bg-bg/40 py-2.5">
            <div className={`gl-num text-xl font-black ${cls}`}>{v as number}</div>
            <div className="mt-0.5 text-[10px] uppercase tracking-[0.14em] text-muted">{l as string}</div>
          </div>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>{done}/{c.counts.total} accounted for</span>
        <span className="flex items-center gap-2">2h summary <SlaBadge state={sla.state} /></span>
      </div>
      <ProgressBar className="mt-2" value={done} total={c.counts.total} />
    </Link>
  );
}
