/** Email transports. Demo campaigns can only ever reach the simulated transport (D-T10). */
import { randomUUID } from "node:crypto";

export interface OutboundEmail {
  from: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  text: string;
  headers: Record<string, string>;
  idempotencyKey: string;
  /** RFC Message-ID we store; Gmail sends it as-is so replies can be matched by thread headers. */
  messageId?: string;
}

export class PermanentSendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentSendError";
  }
}

export interface Transport {
  readonly name: "simulated" | "resend" | "gmail";
  send(email: OutboundEmail): Promise<{ providerId: string }>;
}

/** Records the message as delivered without any network call. */
export class SimulatedTransport implements Transport {
  readonly name = "simulated" as const;
  public sent: OutboundEmail[] = [];
  /** Test hook: make the next N sends fail transiently. */
  public failNext = 0;
  async send(email: OutboundEmail) {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error("Simulated transient transport failure");
    }
    this.sent.push(email);
    return { providerId: `sim_${randomUUID()}` };
  }
}

export class ResendTransport implements Transport {
  readonly name = "resend" as const;
  constructor(private apiKey: string) {}
  async send(email: OutboundEmail) {
    const { Resend } = await import("resend");
    const client = new Resend(this.apiKey);
    const { data, error } = await client.emails.send(
      {
        from: email.from,
        to: [email.to],
        replyTo: email.replyTo ?? undefined,
        subject: email.subject,
        text: email.text,
        headers: email.headers,
      },
      { idempotencyKey: email.idempotencyKey.slice(0, 256) },
    );
    if (error) {
      const status = (error as { statusCode?: number }).statusCode ?? 0;
      const msg = `${error.name}: ${error.message}`;
      // 4xx other than 429 are configuration/validation problems: retrying will not help.
      if (status >= 400 && status < 500 && status !== 429) throw new PermanentSendError(msg);
      throw new Error(msg);
    }
    if (!data?.id) throw new Error("Resend returned no message id");
    return { providerId: data.id };
  }
}

/** Sends through a Gmail / Google Workspace mailbox over SMTP with an app password. */
export class GmailTransport implements Transport {
  readonly name = "gmail" as const;
  constructor(
    private user: string,
    private appPassword: string,
  ) {}
  private async client() {
    const nodemailer = (await import("nodemailer")).default;
    return nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: this.user, pass: this.appPassword }, connectionTimeout: 15_000, socketTimeout: 20_000 });
  }
  /** Checks the login without sending anything. */
  async verify(): Promise<void> {
    await (await this.client()).verify();
  }
  async send(email: OutboundEmail) {
    try {
      const info = await (await this.client()).sendMail({
        from: email.from,
        to: email.to,
        replyTo: email.replyTo ?? undefined,
        subject: email.subject,
        text: email.text,
        headers: email.headers,
        messageId: email.messageId,
      });
      return { providerId: `gmail_${info.messageId}` };
    } catch (err) {
      const e = err as { code?: string; responseCode?: number; message: string };
      // Bad credentials and 5xx rejections will not succeed on retry.
      if (e.code === "EAUTH" || (e.responseCode && e.responseCode >= 500)) throw new PermanentSendError(`Gmail: ${e.message}`);
      throw new Error(`Gmail: ${e.message}`);
    }
  }
}
