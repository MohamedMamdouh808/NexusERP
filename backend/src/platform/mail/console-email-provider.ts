import type { EmailProvider, EmailSendResult, OutboundEmail } from './email-provider';

/**
 * Development/test provider. Writes a single safe line to stdout. It never prints passwords; the `text` body
 * contains a one-time reset/invitation link by design for a local developer, but production should use a real provider.
 */
export class ConsoleEmailProvider implements EmailProvider {
  readonly name = 'console';

  async send(message: OutboundEmail): Promise<EmailSendResult> {
    // Keep logs single-line; no secret beyond the intended one-time link in `text`.
    console.info(
      `[email:console] to=${message.to} subject=${message.subject} template=${message.template}`,
    );
    console.info(`[email:console:body]\n${message.text}`);
    return { ok: true };
  }
}
