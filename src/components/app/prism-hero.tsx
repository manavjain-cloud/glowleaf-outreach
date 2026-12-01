import { BotanicalArt } from "./botanical-art";
import { cn } from "@/lib/utils";

const FACES = [
  { cls: "front", word: "OUTREACH", v: 0 as const },
  { cls: "bottom", word: "NEGOTIATE", v: 1 as const },
  { cls: "back", word: "ESCALATE", v: 2 as const },
  { cls: "top", word: "CONFIRM", v: 3 as const },
];

/** Four-sided rotating prism, pure CSS transforms (perspective 2000px, preserve-3d). */
export function Prism({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div className={cn("gl-stage flex items-center justify-center", className)} aria-hidden>
      <div className={cn("gl-prism", compact && "compact")}>
        {FACES.map((f) => (
          <div key={f.cls} className={cn("gl-face gl-art", f.cls)}>
            <BotanicalArt variant={f.v} />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-bg/90 to-transparent p-4">
              <span className={cn("gl-label text-lime/90", compact && "text-[9px]")}>{f.word}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
