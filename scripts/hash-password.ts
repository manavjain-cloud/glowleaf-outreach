/**
 * Prints an ADMIN_PASSWORD_HASH for a password typed on stdin. Input is hidden while you type and the
 * password is never written anywhere. Never pass passwords as CLI arguments.
 * Usage: npm run hash-password [-- --out <file>]   (--out writes only the hash line to that file)
 */
import { createInterface } from "node:readline";
import { writeFileSync } from "node:fs";
import { hashPassword } from "../src/server/auth/password";

const outIdx = process.argv.indexOf("--out");
const outFile = outIdx >= 0 ? process.argv[outIdx + 1] : null;

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
const prompt = "New manager password (min 12 chars, hidden): ";
let muted = false;
// Hide typed characters: echo nothing while the password is being entered.
(rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
  if (!muted || s.includes(prompt)) process.stdout.write(s);
};
rl.question(prompt, async (pw) => {
  muted = false;
  rl.close();
  process.stdout.write("\n");
  try {
    const line = `ADMIN_PASSWORD_HASH=${await hashPassword(pw.trim())}`;
    if (outFile) {
      writeFileSync(outFile, line + "\n", { mode: 0o600 });
      console.log(`Hash written to ${outFile} (the password itself was not stored).`);
    } else {
      console.log(line);
    }
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
});
muted = true;
