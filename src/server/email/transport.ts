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
}

export class PermanentSendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentSendError";
  }
}

export interface Transport {
  readonly name: "simulated" | "resend";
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
