export function LogoMark({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <defs>
        <linearGradient id="lm" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#558b56" /><stop offset="1" stopColor="#b6d58c" /></linearGradient>
      </defs>
      <path d="M6 26 C 6 13, 15 5, 27 5 C 27 18, 19 27, 6 26 Z" fill="url(#lm)" />
      <path d="M8 24 C 13 18, 18 13, 24 8" stroke="#050806" strokeWidth="1.6" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark />
      <span className="text-[15px] font-black uppercase tracking-[0.22em]">Glowleaf</span>
    </span>
  );
}
