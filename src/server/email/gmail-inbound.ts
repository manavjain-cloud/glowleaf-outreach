/**
 * Reads creator replies from the connected Gmail inbox over IMAP.
 *
 * Privacy: this is a real person's mailbox. Only message headers are inspected, and a message body is
 * downloaded only when it is clearly part of an outreach thread: addressed to one of our reply tokens,
 * referencing a Message-ID we sent, or coming from a creator in a live campaign. Nothing is marked read,
 * moved or deleted. Both the inbox and Spam are checked.
 */
import type { Deps } from "../deps-types";
import { gmailConfigured } from "../config/env";
import { ingestInbound, bareAddress } from "../workflow/inbound";

const WATCH_DAYS = 14;
const MIN_INTERVAL_MS = 20_000;
let lastPoll = 0;

export interface MailHeader {
  messageId: string | null;
  from: string;
  recipients: string[];
  threadIds: string[];
}

/** Pure relevance filter, so it can be tested without a mailbox. */
export function isOutreachReply(h: MailHeader, ourMessageIds: Set<string>, creatorEmails: Set<string>): boolean {
  if (h.messageId && ourMessageIds.has(h.messageId)) return false; // our own outgoing copy
  if (h.recipients.some((r) => /\+r\.[A-Za-z0-9_-]{16,64}@/.test(r))) return true;
  if (h.threadIds.some((id) => ourMessageIds.has(id))) return true;
  return creatorEmails.has(h.from);
}

/** The inbox plus the Spam folder, found by its IMAP flag because its name depends on the account language. */
export function replyMailboxes(folders: { path: string; specialUse?: string }[]): string[] {
  return ["INBOX", ...folders.filter((f) => f.specialUse === "\\Junk").map((f) => f.path)];
}

export async function pollGmail(deps: Deps, opts: { force?: boolean } = {}): Promise<number> {
  if (!gmailConfigured(deps.env)) return 0;
  if (!opts.force && Date.now() - lastPoll < MIN_INTERVAL_MS) return 0;
  const since = new Date(deps.now().getTime() - WATCH_DAYS * 86_400_000);
  const watched = await deps.db.query<{ email: string; since: Date }>(
    `select lower(i.creator_email) as email, c.launched_at as since from invitations i join campaigns c on c.id = i.campaign_id
     where c.mode = 'LIVE' and c.launched_at > $1`,
    [since],
  );
  if (!watched.rows.length) return 0;
  lastPoll = Date.now();
  const creators = new Set(watched.rows.map((r) => r.email));
  const earliest = new Date(Math.min(...watched.rows.map((r) => new Date(r.since).getTime())));
  const sent = await deps.db.query<{ id: string }>("select rfc_message_id as id from email_outbox where mode = 'LIVE' and created_at > $1", [since]);
  const ourIds = new Set(sent.rows.map((r) => r.id));

  const { ImapFlow } = await import("imapflow");
  const { simpleParser } = await import("mailparser");
  const client = new ImapFlow({ host: "imap.gmail.com", port: 993, secure: true, auth: { user: deps.env.gmailUser!, pass: deps.env.gmailAppPassword! }, logger: false, socketTimeout: 30_000 });
  let ingested = 0;
  await client.connect();
  try {
    // Replies sometimes land in Spam, so it is checked too (same relevance filter; DMARC failures are still quarantined).
    for (const mailbox of replyMailboxes(await client.list())) {
      const lock = await client.getMailboxLock(mailbox);
      try {
        const uids = (await client.search({ since: earliest }, { uid: true })) || [];
        if (!uids.length) continue;
        const metas = await client.fetchAll(uids.slice(-300), { uid: true, envelope: true, internalDate: true, headers: ["references", "in-reply-to", "delivered-to"] }, { uid: true });
        for (const m of metas) {
          // IMAP "since" is date-only; skip anything older than the campaign itself.
          if (m.internalDate && new Date(m.internalDate).getTime() < earliest.getTime()) continue;
          const raw = m.headers?.toString() ?? "";
          const delivered = [...raw.matchAll(/^delivered-to:\s*(\S+)/gim)].map((x) => x[1]);
          const header: MailHeader = {
            messageId: m.envelope?.messageId ?? null,
            from: (m.envelope?.from?.[0]?.address ?? "").toLowerCase(),
            recipients: [...(m.envelope?.to ?? []), ...(m.envelope?.cc ?? [])].map((a) => a.address ?? "").concat(delivered),
            threadIds: raw.match(/<[^<>\s]+>/g) ?? [],
          };
          if (!isOutreachReply(header, ourIds, creators)) continue;
          const providerId = `gmail_in_${header.messageId ?? m.uid}`;
          const seen = await deps.db.query("select 1 from email_messages where direction = 'INBOUND' and provider_id = $1", [providerId]);
          if (seen.rows.length) continue;
          const full = await client.fetchOne(String(m.uid), { source: true }, { uid: true });
          if (!full || !full.source) continue;
          const mail = await simpleParser(full.source);
          const auth = String(mail.headers.get("authentication-results") ?? "");
          const refs = mail.references;
          await ingestInbound(deps, {
            providerId,
            mode: "LIVE",
            simulated: false,
            from: bareAddress(mail.from?.value?.[0]?.address ?? header.from),
            to: header.recipients.filter(Boolean),
            subject: mail.subject ?? "",
            text: mail.text ?? "",
            rfcMessageId: mail.messageId ?? header.messageId,
            inReplyTo: mail.inReplyTo ?? null,
            references: Array.isArray(refs) ? refs.join(" ") : (refs ?? null),
            authentication: /dmarc=fail/i.test(auth) ? { dmarc: "fail" } : null,
          });
          ingested++;
        }
      } finally {
        lock.release();
      }
    }
  } finally {
    await client.logout().catch(() => client.close());
  }
  return ingested;
}
