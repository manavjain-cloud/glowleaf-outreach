export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-3 w-32 animate-pulse rounded bg-white/5" />
      <div className="h-12 w-2/3 animate-pulse rounded-xl bg-white/5" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-28 animate-pulse rounded-2xl bg-white/[0.04]" />)}</div>
      <div className="h-72 animate-pulse rounded-2xl bg-white/[0.04]" />
    </div>
  );
}
