import { fmtDuration } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

export type SlaState = "met" | "missed" | "on-track" | "at-risk" | "breached";

export function slaState(startedAt: Date, targetMinutes: number, finishedAt: Date | null, now: Date): { state: SlaState; elapsed: number; remaining: number } {
  const end = finishedAt ?? now;
  const elapsed = (end.getTime() - startedAt.getTime()) / 60_000;
  const remaining = targetMinutes - elapsed;
  if (finishedAt) return { state: elapsed <= targetMinutes ? "met" : "missed", elapsed, remaining };
  if (remaining < 0) return { state: "breached", elapsed, remaining };
  if (remaining < targetMinutes * 0.25) return { state: "at-risk", elapsed, remaining };
  return { state: "on-track", elapsed, remaining };
}

const TONE = { met: "green", missed: "red", "on-track": "leaf", "at-risk": "amber", breached: "red" } as const;
const LABEL = { met: "Target met", missed: "Target missed", "on-track": "On track", "at-risk": "At risk", breached: "SLA breached" } as const;

export function SlaBadge({ state }: { state: SlaState }) {
  return <Badge tone={TONE[state]}>{LABEL[state]}</Badge>;
}

/** One target per panel — the 2-hour summary target and the 1-day deal target are never combined. */
export function SlaPanel({ title, subtitle, startedAt, targetMinutes, finishedAt, now, finishedLabel }: { title: string; subtitle: string; startedAt: Date; targetMinutes: number; finishedAt: Date | null; now: Date; finishedLabel: string }) {
  const s = slaState(startedAt, targetMinutes, finishedAt, now);
  const pct = Math.min(100, Math.max(0, (s.elapsed / targetMinutes) * 100));
  return (
    <div className="gl-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="gl-label">{title}</div>
          <div className="mt-1 text-xs text-muted">{subtitle}</div>
        </div>
        <SlaBadge state={s.state} />
      </div>
      <div className="mt-5 grid grid-cols-3 gap-3 text-sm">
        <div><div className="text-[11px] text-muted">Target</div><div className="gl-num">{fmtDuration(targetMinutes)}</div></div>
        <div><div className="text-[11px] text-muted">{finishedAt ? finishedLabel : "Elapsed"}</div><div className="gl-num">{fmtDuration(s.elapsed)}</div></div>
        <div><div className="text-[11px] text-muted">{finishedAt ? "Margin" : "Remaining"}</div><div className={`gl-num ${s.remaining < 0 ? "text-danger" : ""}`}>{s.remaining < 0 ? `−${fmtDuration(-s.remaining)}` : fmtDuration(s.remaining)}</div></div>
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
        <div className={`h-full rounded-full ${s.state === "breached" || s.state === "missed" ? "bg-danger" : s.state === "at-risk" ? "bg-amber" : "bg-accent"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
