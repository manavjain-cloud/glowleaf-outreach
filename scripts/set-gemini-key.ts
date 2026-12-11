/**
 * Reads a Gemini API key with hidden input, checks it against the Gemini API, and saves it to the
 * git-ignored file .gemini-key so it can be moved into Vercel without being pasted into chat.
 * Usage (Windows PowerShell): npx.cmd tsx scripts/set-gemini-key.ts
 */
import { createInterface } from "node:readline";
import { writeFileSync } from "node:fs";

const MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";
const prompt = "Paste the new Gemini API key (hidden), then press Enter: ";

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
let muted = false;
(rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
  if (!muted || s.includes(prompt)) process.stdout.write(s);
};
rl.question(prompt, async (raw) => {
  muted = false;
  rl.close();
  process.stdout.write("\n");
  const key = raw.trim();
  if (key.length < 20 || /\s/.test(key)) {
    console.error("That does not look like an API key. Nothing was saved.");
    process.exit(1);
  }
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ parts: [{ text: "Reply OK" }] }], generationConfig: { maxOutputTokens: 5 } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.status === 401 || res.status === 403 || res.status === 400) {
      console.error(`Google rejected this key (HTTP ${res.status}). Nothing was saved.`);
      process.exit(1);
    }
    if (!res.ok) console.log(`Key accepted, but ${MODEL} answered HTTP ${res.status} (busy or rate-limited). Saving anyway.`);
    else console.log(`Key works with ${MODEL}.`);
  } catch (e) {
    console.log(`Could not reach Gemini to check the key (${(e as Error).message}). Saving anyway.`);
  }
  writeFileSync(".gemini-key", key + "\n", { mode: 0o600 });
  console.log("Saved to .gemini-key (git-ignored). Tell Claude it's done.");
});
muted = true;
