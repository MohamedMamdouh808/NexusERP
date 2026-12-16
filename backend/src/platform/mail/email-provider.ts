/** One outbound email as persisted in `email_outbox`. No secrets beyond a reset/invitation link in `text`. */
export interface OutboundEmail {
  readonly id: string;
  readonly organizationId: string | null;
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string | null;
  readonly template: string;
  readonly variables: unknown;
}

export interface EmailSendResult {
  readonly ok: boolean;
  readonly error?: string;
}

/** Vendor-neutral sender. Implementations must not throw; failure is a result. */
export interface EmailProvider {
  readonly name: string;
  send(message: OutboundEmail): Promise<EmailSendResult>;
}
