import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const badgeVariants = cva("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.14em] whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "border-line text-muted",
      green: "border-accent/40 bg-accent/10 text-lime",
      leaf: "border-leaf/50 bg-leaf/15 text-accent",
      amber: "border-amber/45 bg-amber/10 text-amber",
      red: "border-danger/45 bg-danger/10 text-danger",
      info: "border-info/40 bg-info/10 text-info",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ className, tone, ...props }: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
