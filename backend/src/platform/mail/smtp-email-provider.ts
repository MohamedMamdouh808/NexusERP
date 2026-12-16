import type { EmailProvider, EmailSendResult, OutboundEmail } from './email-provider';

/**
 * Optional SMTP provider. No hard dependency is added: if `nodemailer` is not installed or `SMTP_HOST` is unset,
 * the send is reported failed and the outbox row stays `FAILED`. Production can install/configure separately.
 */
export class SmtpEmailProvider implements EmailProvider {
  readonly name = 'smtp';
  private cachedSignature: string | null = null;
  private cachedTransporter: { sendMail: (mail: unknown) => Promise<unknown> } | null = null;

  private async getTransporter(host: string) {
    const port = Number(process.env.SMTP_PORT ?? 587);
    const secure = process.env.SMTP_SECURE === 'true';
    const user = process.env.SMTP_USER;
    const pass = process.env.SMTP_PASS ?? '';
    const signature = `${host}|${port}|${secure}|${user ?? ''}|${pass}`;

    if (this.cachedTransporter && this.cachedSignature === signature) {
      return this.cachedTransporter;
    }

    // Optional dynamic import: no compile-time dependency. If absent, report failed.
    const dynamicImport = new Function('specifier', 'return import(specifier)') as (
      s: string,
    ) => Promise<unknown>;
    const nodemailer = (await dynamicImport('nodemailer')) as {
      createTransport?: (opts: unknown) => { sendMail: (mail: unknown) => Promise<unknown> };
    };
    if (typeof nodemailer.createTransport !== 'function') {
      return null;
    }

    this.cachedTransporter = nodemailer.createTransport({
      pool: true,
      maxConnections: 5,
      host,
      port,
      secure,
      auth: user !== undefined ? { user, pass } : undefined,
    });
    this.cachedSignature = signature;
    return this.cachedTransporter;
  }

  async send(message: OutboundEmail): Promise<EmailSendResult> {
    const host = process.env.SMTP_HOST;
    if (!host) return { ok: false, error: 'SMTP_HOST is not set.' };

    try {
      const transporter = await this.getTransporter(host);
      if (!transporter) {
        return { ok: false, error: 'nodemailer is not installed.' };
      }
      await transporter.sendMail({
        from: process.env.SMTP_FROM ?? 'noreply@nexuserp.local',
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html ?? undefined,
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }
}
