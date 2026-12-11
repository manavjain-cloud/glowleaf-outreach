import { describe, expect, it } from "vitest";
import { isOutreachReply, replyMailboxes, type MailHeader } from "@/server/email/gmail-inbound";
import { replyAddress } from "@/server/email/outbox";
import { defaultSettings, getSettings } from "@/server/settings/service";
import { readEnv } from "@/server/config/env";
import { makeHarness } from "../helpers/harness";
import { readTemplate } from "../helpers/workbooks";
import { ingestInbound } from "@/server/workflow/inbound";

const ours = new Set(["<sent-1@x.test>"]);
const creators = new Set(["creator@x.test"]);
const h = (o: Partial<MailHeader>): MailHeader => ({ messageId: "<new@y.test>", from: "someone@else.test", recipients: ["me@school.test"], threadIds: [], ...o });

describe("Gmail inbox filter (only outreach mail is ever read)", () => {
  it("ignores unrelated personal mail", () => expect(isOutreachReply(h({}), ours, creators)).toBe(false));
  it("takes mail to a reply token", () => expect(isOutreachReply(h({ recipients: ["me+r.abcdefghijklmnop1234@school.test"] }), ours, creators)).toBe(true));
  it("takes replies in a thread we started", () => expect(isOutreachReply(h({ threadIds: ["<sent-1@x.test>"] }), ours, creators)).toBe(true));
  it("takes mail from an invited creator", () => expect(isOutreachReply(h({ from: "creator@x.test" }), ours, creators)).toBe(true));
  it("skips our own outgoing copy", () => expect(isOutreachReply(h({ messageId: "<sent-1@x.test>", from: "creator@x.test" }), ours, creators)).toBe(false));
});

describe("Gmail mode", () => {
  const env = readEnv({ GMAIL_USER: "Me@School.test", GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop" } as unknown as NodeJS.ProcessEnv);
  it("strips spaces from the app password", () => expect(env.gmailAppPassword).toBe("abcdefghijklmnop"));
  it("uses the mailbox as sender and plus-addresses for replies", async () => {
    const hs = await makeHarness({ env: { GMAIL_USER: "me@school.test", GMAIL_APP_PASSWORD: "abcdefghijklmnop" } });
    const s = await getSettings(hs.db, hs.env);
    expect(s.sender.fromEmail).toBe("me@school.test");
    expect(replyAddress("TokenABCdef1234567890", s)).toBe("me+r.TokenABCdef1234567890@school.test");
  });
  it("without Gmail, replies still use the inbound domain", () => {
    expect(replyAddress("t".repeat(20), defaultSettings({ feeCurrency: null, resendFromEmail: null, resendInboundDomain: "in.x.test" }))).toBe(`reply+${"t".repeat(20)}@in.x.test`);
  });
  it("routes a reply sent to the plus-address to its invitation", async () => {
    const hs = await makeHarness({ env: { GMAIL_USER: "me@school.test", GMAIL_APP_PASSWORD: "abcdefghijklmnop" } });
    const cid = await hs.launch(await readTemplate());
    const replyTo = (await hs.outbox("kind = 'INVITE'"))[0].reply_to as string;
    expect(replyTo).toMatch(/^me\+r\.[A-Za-z0-9_-]{16,}@school\.test$/);
    const r = await ingestInbound(hs.deps, { providerId: "g1", mode: "DEMO", simulated: true, from: "riya.kapoor@example.com", to: [replyTo], subject: "Re", text: "Yes, sounds good.", rfcMessageId: "<r@y>", inReplyTo: null, references: null });
    expect(r.status).toBe("ROUTED");
    await hs.drain();
    expect((await hs.inv(cid, "INV-001")).status).toBe("CONFIRMED");
  });
});

describe("folders checked for replies", () => {
  it("includes Spam by its flag, whatever it is called", () => {
    expect(replyMailboxes([{ path: "INBOX" }, { path: "[Gmail]/Spam", specialUse: "\\Junk" }, { path: "[Gmail]/Sent Mail", specialUse: "\\Sent" }])).toEqual(["INBOX", "[Gmail]/Spam"]);
  });
});
