import { cn } from "@/lib/utils";

export function PageHeader({ label, title, description, actions, className }: { label: React.ReactNode; title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("mb-8 flex flex-col gap-5 sm:mb-10 lg:flex-row lg:items-end lg:justify-between", className)}>
      <div className="min-w-0">
        <div className="gl-label text-accent">{label}</div>
        <h1 className="gl-display mt-3 break-words text-4xl sm:text-5xl">{title}</h1>
        {description && <div className="mt-3 max-w-2xl text-sm leading-relaxed text-muted sm:text-base">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line px-6 py-12 text-center">
      <div className="gl-heading text-base">{title}</div>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}
