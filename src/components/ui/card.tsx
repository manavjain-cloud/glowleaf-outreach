import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("gl-card p-5 sm:p-6", className)} {...props} />;
}
export function CardHeader({ label, title, action, className }: { label?: string; title?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-5 flex flex-wrap items-start justify-between gap-3", className)}>
      <div>
        {label && <div className="gl-label">{label}</div>}
        {title && <h2 className="gl-heading mt-1.5 text-lg sm:text-xl">{title}</h2>}
      </div>
      {action}
    </div>
  );
}
