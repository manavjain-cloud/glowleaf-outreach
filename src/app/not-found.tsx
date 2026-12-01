import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="gl-label text-accent">404</div>
      <h1 className="gl-display text-5xl">Not found</h1>
      <p className="text-muted">That page or record does not exist.</p>
      <Link href="/" className="gl-link text-sm">Back to overview</Link>
    </div>
  );
}
