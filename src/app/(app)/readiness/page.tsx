import { CheckCircle2 } from "lucide-react";
import { NINE_CHECKS } from "@/content/nine-checks";
import { PageHeader } from "@/components/app/page-header";

export const metadata = { title: "Nine Checks" };

export default function ReadinessPage() {
  return (
    <div className="space-y-10">
      <PageHeader label="Build readiness" title="Nine Checks" description="Why Glowleaf qualifies for an AI build — the pre-build assessment, with evidence from the case brief, the input template and the Component Map. This is not a runtime AI decision." />
      {NINE_CHECKS.map((g, gi) => (
        <section key={g.group}>
          <div className="mb-4 flex items-baseline gap-3">
            <span className="gl-label text-accent">{String(gi * 3 + 1).padStart(2, "0")}–{String(gi * 3 + 3).padStart(2, "0")}</span>
            <h2 className="gl-heading text-2xl">{g.group}</h2>
            <span className="text-sm text-muted">{g.tagline}</span>
          </div>
          <div className="grid gap-3 lg:grid-cols-3">
            {g.checks.map((c) => (
              <article key={c.n} className="gl-card flex flex-col p-6">
                <div className="flex items-start justify-between gap-3">
                  <span className="gl-display text-5xl text-white/10">{c.n}</span>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-lime"><CheckCircle2 className="h-3.5 w-3.5" />{c.verdict}</span>
                </div>
                <h3 className="gl-heading mt-3 text-xl">{c.question}</h3>
                <ul className="mt-4 space-y-2 text-sm leading-relaxed">
                  {c.evidence.map((e) => <li key={e} className="flex gap-2"><span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-accent" />{e}</li>)}
                </ul>
                {c.note && <p className="mt-4 rounded-xl border border-line bg-bg/50 p-3 text-xs leading-relaxed text-muted">{c.note}</p>}
                <p className="mt-auto pt-4 text-[11px] uppercase tracking-[0.14em] text-muted/80">Source: {c.source}</p>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
