/** Prints an ADMIN_PASSWORD_HASH for a password typed on stdin (never pass passwords as CLI arguments). */
import { createInterface } from "node:readline";
import { hashPassword } from "../src/server/auth/password";

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
rl.question("New manager password (min 12 chars): ", async (pw) => {
  rl.close();
  try {
    console.log(`\nADMIN_PASSWORD_HASH=${await hashPassword(pw.trim())}`);
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
});
