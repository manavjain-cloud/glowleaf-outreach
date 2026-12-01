/**
 * Original abstract botanical artwork drawn in SVG for this app (no third-party images,
 * no depiction of Glowleaf products or packaging).
 */
import { cn } from "@/lib/utils";

export function BotanicalArt({ variant, className }: { variant: 0 | 1 | 2 | 3; className?: string }) {
  const id = `ba${variant}`;
  return (
    <svg viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" className={cn("h-full w-full", className)} aria-hidden>
      <defs>
        <radialGradient id={`${id}g`} cx="35%" cy="30%" r="80%">
          <stop offset="0" stopColor={["#2c5a3c", "#3f7952", "#24402c", "#1d3324"][variant]} />
          <stop offset="0.55" stopColor="#0d1610" />
          <stop offset="1" stopColor="#050806" />
        </radialGradient>
        <linearGradient id={`${id}l`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c9e6a7" stopOpacity="0.9" />
          <stop offset="1" stopColor="#3f7952" stopOpacity="0.15" />
        </linearGradient>
      </defs>
      <rect width="400" height="400" fill={`url(#${id}g)`} />
      {variant === 0 && (
        <g fill="none" stroke={`url(#${id}l)`} strokeLinecap="round">
          <path d="M70 360 C 140 250, 230 150, 340 40" strokeWidth="3" />
          {Array.from({ length: 11 }).map((_, i) => {
            const t = 0.08 + i * 0.08;
            const x = 70 + 270 * t, y = 360 - 320 * t;
            return <g key={i}><path d={`M${x} ${y} q ${-40 - i * 2} ${-10} ${-70 - i * 3} ${-55}`} strokeWidth="1.4" /><path d={`M${x} ${y} q ${30 + i} ${25} ${70 + i * 2} ${30}`} strokeWidth="1.4" /></g>;
          })}
        </g>
      )}
      {variant === 1 && (
        <g>
          {Array.from({ length: 7 }).map((_, i) => (
            <circle key={i} cx={200 + Math.cos(i) * 60} cy={210 + Math.sin(i * 1.3) * 50} r={110 - i * 13} fill="none" stroke="#8dbb78" strokeOpacity={0.08 + i * 0.07} strokeWidth="1.2" />
          ))}
          <circle cx="232" cy="176" r="34" fill="#c9e6a7" fillOpacity="0.18" />
          <circle cx="232" cy="176" r="10" fill="#c9e6a7" fillOpacity="0.75" />
        </g>
      )}
      {variant === 2 && (
        <g fill="none" stroke="#8dbb78" strokeLinecap="round">
          {Array.from({ length: 9 }).map((_, i) => (
            <path key={i} d={`M${-20 + i * 50} 420 C ${30 + i * 40} ${300 - i * 8}, ${-10 + i * 55} ${160}, ${60 + i * 42} ${-20}`} strokeOpacity={0.12 + (i % 3) * 0.12} strokeWidth={1 + (i % 2)} />
          ))}
          <ellipse cx="270" cy="120" rx="70" ry="28" transform="rotate(-38 270 120)" fill="#3f7952" fillOpacity="0.35" stroke="#c9e6a7" strokeOpacity="0.5" />
        </g>
      )}
      {variant === 3 && (
        <g>
          {Array.from({ length: 16 }).map((_, i) => {
            const a = (i / 16) * Math.PI * 2;
            return <ellipse key={i} cx={200 + Math.cos(a) * 70} cy={200 + Math.sin(a) * 70} rx="70" ry="16" transform={`rotate(${(a * 180) / Math.PI} ${200 + Math.cos(a) * 70} ${200 + Math.sin(a) * 70})`} fill="#8dbb78" fillOpacity={0.05 + (i % 4) * 0.04} stroke="#c9e6a7" strokeOpacity="0.25" />;
          })}
          <circle cx="200" cy="200" r="18" fill="#c9e6a7" fillOpacity="0.6" />
        </g>
      )}
    </svg>
  );
}
