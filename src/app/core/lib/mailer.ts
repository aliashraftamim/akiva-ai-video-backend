import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../../config/env.js";

export type MailMessage = { to: string; subject: string; text: string };

let transporter: Transporter | undefined;

function smtpTransport(host: string): Transporter {
  transporter ??= nodemailer.createTransport({
    host,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? "" } : undefined,
  });
  return transporter;
}

/**
 * Sends plain-text email over SMTP (ADR-0010). Kept on an object so tests can
 * `vi.spyOn(mailer, "send")`. Without SMTP_HOST the message is printed to the
 * console in development (so a reset link can still be used locally), dropped in
 * tests, and refused in production.
 */
export const mailer = {
  async send(message: MailMessage): Promise<void> {
    if (env.SMTP_HOST) {
      await smtpTransport(env.SMTP_HOST).sendMail({ from: env.MAIL_FROM, ...message });
      return;
    }
    if (env.NODE_ENV === "production") {
      throw new Error("SMTP_HOST is not set, so email cannot be sent.");
    }
    if (env.NODE_ENV === "development") {
      console.info(
        `[mailer] SMTP_HOST not set; email not sent.\nTo: ${message.to}\nSubject: ${message.subject}\n\n${message.text}`,
      );
    }
  },
};
