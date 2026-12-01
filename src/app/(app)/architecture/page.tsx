import { ACTORS, STAGES, type CellKind } from "@/content/component-map";
import { PageHeader } from "@/components/app/page-header";

export const metadata = { title: "Component map" };

const KIND: Record<CellKind, { cls: string; label: string }> = {
  human: { cls: "border-amber/45 bg-amber/[0.06]", label: "Human" },
  data: { cls: "border-info/30", label: "Data input" },
  context: { cls: "border-line-strong", label: "Context" },
  rules: { cls: "border-accent/45 bg-accent/[0.05]", label: "Deterministic rules" },
  ai: { cls: "border-info/50 bg-info/[0.06]", label: "AI interpretation" },
  email: { cls: "border-lime/35", label: "Email output" },
  db: { cls: "border-leaf/60 bg-leaf/[0.08]", label: "Persistence" },
  schedule: { cls: "border-accent/25 border-dashed", label: "Scheduled / orchestrated" },
  none: { cls: "border-line opacity-60", label: "No AI / n.a." },
};

export default function ArchitecturePage() {
  return (
    <div className="space-y-6">
      <PageHeader label="Architecture" title="Component map" description="The supplied six-stage map, re-traced to the implemented system: one row per actor, explicit human gate, Gemini kept apart from the fee rules." />
      <div className="flex flex-wrap gap-2 text-[11px]">
        {Object.entries(KIND).map(([k, v]) => <span key={k} className={`rounded-full border px-3 py-1 ${v.cls}`}>{v.label}</span>)}
      </div>
      <div className="overflow-x-auto pb-4">
        <div className="grid min-w-[1180px] grid-cols-[170px_repeat(6,1fr)] gap-2">
          <div className="gl-label self-end pb-2">Actor</div>
          {STAGES.map((s, i) => <div key={s} className="gl-label self-end pb-2 text-accent">{String(i + 1).padStart(2, "0")} {s}</div>)}
          {ACTORS.map((a) => (
            <div key={a.name} className="contents">
              <div className="rounded-xl border border-line bg-elevated p-3">
                <div className="text-xs font-black uppercase tracking-[0.12em]">{a.name}</div>
                <div className="mt-1 text-[11px] text-muted">{a.role}</div>
              </div>
              {a.cells.map((c, i) => (
                <div key={i} className={`relative rounded-xl border p-3 ${KIND[c.kind].cls} ${c.title === "HUMAN REVIEW GATE" ? "ring-2 ring-amber/50" : ""}`}>
                  <div className="text-[11px] font-bold uppercase tracking-[0.1em]">{c.title}</div>
                  <p className="mt-1 text-[11.5px] leading-snug text-muted">{c.text}</p>
                  {c.code && <p className="mt-1.5 font-mono text-[10px] text-accent/80">{c.code}</p>}
                  {i < 5 && <span className="absolute -right-[7px] top-1/2 z-10 -translate-y-1/2 text-[10px] text-muted" aria-hidden>→</span>}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted">Runtime path: Manager upload → Workbook validation → Neon records → Per-invite workflow → Resend outreach → Creator reply webhook → Gemini extraction → Rules decision → Reply / escalation → Final summary.</p>
    </div>
  );
}
