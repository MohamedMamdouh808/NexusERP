import type { EmailProvider, EmailSendResult } from './email-provider';

/** Test provider: accepts everything, sends nothing. */
export class NullEmailProvider implements EmailProvider {
  readonly name = 'null';

  async send(): Promise<EmailSendResult> {
    return { ok: true };
  }
}
