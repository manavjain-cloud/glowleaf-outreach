"use client";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-lg rounded-3xl border border-danger/40 bg-danger/5 p-8 text-center">
      <div className="gl-label text-danger">Something went wrong</div>
      <h1 className="gl-heading mt-3 text-2xl">This view could not load</h1>
      <p className="mt-3 text-sm text-muted">No workflow change was made by this error. If the database is unavailable, nothing is sent until it recovers.{error.digest ? ` Reference: ${error.digest}` : ""}</p>
      <button onClick={reset} className="mt-6 rounded-full border border-line px-5 py-2 text-sm hover:bg-white/5">Try again</button>
    </div>
  );
}
