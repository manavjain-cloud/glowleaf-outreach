import { cn } from "@/lib/utils";

export function Metric({ label, value, hint, tone, className }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "green" | "amber" | "red" | "info"; className?: string }) {
  const color = tone === "green" ? "text-lime" : tone === "amber" ? "text-amber" : tone === "red" ? "text-danger" : tone === "info" ? "text-info" : "text-fg";
  return (
    <div className={cn("gl-card flex flex-col justify-between gap-4 p-5", className)}>
      <div className="gl-label">{label}</div>
      <div>
        <div className={cn("gl-num text-3xl font-black tracking-tight sm:text-4xl", color)}>{value}</div>
        {hint && <div className="mt-1.5 text-xs text-muted">{hint}</div>}
      </div>
    </div>
  );
}

export function ProgressBar({ value, total, className }: { value: number; total: number; className?: string }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]", className)} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-[image:var(--grad-primary)] transition-all duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}
