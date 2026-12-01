/**
 * Deterministic opt-out detector (DECISIONS D-T13). Runs independently of Gemini so that an opt-out
 * is honoured even when the model is unavailable. Patterns are deliberately strong phrases only.
 */
const OPT_OUT_PATTERNS: RegExp[] = [
  /\bunsubscribe\b/i,
  /\bopt(?:\s|-)?(?:me\s+)?out\b/i,
  /\b(?:stop|quit|cease)\s+(?:e-?mailing|emailing|contacting|messaging|sending\s+(?:me\s+)?(?:e-?mails|messages))\b/i,
  /\b(?:do\s*not|don'?t|dont|never)\s+(?:ever\s+)?(?:e-?mail|contact|message|write\s+to)\s+me\b/i,
  /\bremove\s+me\s+from\b/i,
  /\btake\s+me\s+off\b/i,
  /\bno\s+(?:more|further)\s+(?:e-?mails|messages|contact|outreach)\b/i,
  /\bdo\s*not\s+reach\s+out\b/i,
  /\bleave\s+me\s+alone\b/i,
];

export function detectOptOut(text: string): { optOut: boolean; match: string | null } {
  for (const re of OPT_OUT_PATTERNS) {
    const m = text.match(re);
    if (m) return { optOut: true, match: m[0] };
  }
  return { optOut: false, match: null };
}

/** Removes quoted history and signatures-separators so only the creator's new words are analysed. */
export function stripQuotedReply(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    if (/^\s*>/.test(line)) continue;
    if (/^\s*On .{3,200}wrote:\s*$/i.test(line)) break;
    if (/^\s*-{2,}\s*Original Message\s*-{2,}/i.test(line)) break;
    if (/^\s*From:\s.+/i.test(line) && kept.length > 0) break;
    if (/^\s*_{5,}\s*$/.test(line)) break;
    kept.push(line);
  }
  return kept.join("\n").trim();
}
