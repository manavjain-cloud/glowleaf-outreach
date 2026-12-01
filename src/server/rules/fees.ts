/**
 * Fee parsing and formatting. Deterministic, no AI.
 * Understands "12000", "12,000", "1,20,000" (Indian grouping), "12k", "16K", "1.2 lakh", "₹14,000", "Rs. 9500".
 */

const AMOUNT_RE =
  /(?:₹|rs\.?|inr|usd|\$|€|£)?\s*(\d{1,3}(?:,\d{2,3})+|\d+)(?:\.(\d{1,2}))?\s*(k\b|thousand\b|lakhs?\b|lacs?\b|l\b)?/gi;

export interface ExtractedAmount {
  value: number;
  raw: string;
}

export function extractAmounts(text: string): ExtractedAmount[] {
  const out: ExtractedAmount[] = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    const raw = m[0].trim();
    const intPart = m[1].replace(/,/g, "");
    let value = Number(m[2] ? `${intPart}.${m[2]}` : intPart);
    const unit = (m[3] ?? "").toLowerCase();
    if (unit === "k" || unit === "thousand") value *= 1_000;
    else if (unit.startsWith("lakh") || unit.startsWith("lac") || unit === "l") value *= 100_000;
    if (!Number.isFinite(value)) continue;
    out.push({ value: Math.round(value * 100) / 100, raw });
  }
  return out;
}

/**
 * Candidate fee amounts in free text: amounts of at least `minimum` (default 500) so that
 * "1 Reel and 2 Stories", dates ("15 December 2026") and counts are not mistaken for fees.
 */
export function extractFeeCandidates(text: string, minimum = 500): number[] {
  const withoutDates = text
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g, " ")
    .replace(/\b(19|20)\d{2}\b(?!\s*(k|thousand|lakh|lac)\b)/gi, (y, _c, _u, offset: number, s: string) => {
      // keep 4-digit numbers that look like money ("2000 rupees"); drop bare years next to month names
      const around = s.slice(Math.max(0, offset - 12), offset + 16).toLowerCase();
      return /(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/.test(around) ? " " : y;
    });
  const seen = new Set<number>();
  for (const a of extractAmounts(withoutDates)) if (a.value >= minimum) seen.add(a.value);
  return [...seen];
}

/** True when `fee` is literally present in the text in any supported notation (hallucination guard, D-T12). */
export function feeAppearsInText(fee: number, text: string): boolean {
  return extractAmounts(text).some((a) => Math.abs(a.value - fee) < 0.005);
}

/** Plain number as used in emails and the summary line: 12000, 12000.5 → "12000.50". No currency symbol. */
export function formatFee(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** Fee with the configured ISO currency code (never a symbol): "10000 INR". */
export function formatFeeWithCurrency(value: number, currency: string | null | undefined): string {
  return currency ? `${formatFee(value)} ${currency}` : formatFee(value);
}

/** Parses a numeric value read from the workbook. */
export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") {
    const s = v.trim().replace(/,/g, "");
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    return Number(s);
  }
  return null;
}

/** numeric columns come back from Postgres as strings. */
export function num(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) throw new Error(`Expected numeric value, got ${String(v)}`);
  return n;
}
export function numOrNull(v: unknown): number | null {
  return v === null || v === undefined ? null : num(v);
}
