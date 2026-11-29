import nodemailer from "nodemailer";
import type { Config } from "./config.js";

export type Attachment = { filename: string; content: Buffer; contentType?: string };

export type Mailer = {
  /** false when no SMTP is configured in production: email features are switched off. */
  enabled: boolean;
  sendLoginCode(to: string, code: string): Promise<void>;
  send(to: string, subject: string, text: string, html?: string, attachments?: Attachment[]): Promise<void>;
};

/** SMTP when configured; otherwise (development only) prints to the API console. */
export function createMailer(cfg: Config): Mailer {
  if (!cfg.smtp) {
    return {
      enabled: !cfg.production,
      async sendLoginCode(to, code) {
        if (cfg.production) throw new Error("email not configured");
        console.log(`\n[DEV EMAIL] To: ${to}  |  Get Me Deployed login code: ${code}\n`);
      },
      async send(to, subject, text, _html, attachments) {
        if (!cfg.production) console.log(`\n[DEV EMAIL] To: ${to}\nSubject: ${subject}\n${text}${attachments?.length ? `\n[attachments: ${attachments.map((a) => a.filename).join(", ")}]` : ""}\n`);
      },
    };
  }
  const transport = nodemailer.createTransport({
    host: cfg.smtp.host,
    port: cfg.smtp.port,
    secure: cfg.smtp.port === 465,
    auth: { user: cfg.smtp.user, pass: cfg.smtp.pass },
  });
  const from = cfg.smtp.from;
  return {
    enabled: true,
    async sendLoginCode(to, code) {
      await transport.sendMail({
        from, to,
        subject: `Your Get Me Deployed code: ${code}`,
        text: `Your Get Me Deployed sign-in code is ${code}.\n\nIt expires in 10 minutes. If you didn't ask for it, you can ignore this email.`,
        html: `<p>Your Get Me Deployed sign-in code is</p><p style="font-size:28px;letter-spacing:6px;font-weight:600">${code}</p><p>It expires in 10 minutes. If you didn't ask for it, you can ignore this email.</p>`,
      });
    },
    async send(to, subject, text, html, attachments) {
      await transport.sendMail({
        from, to, subject, text, html,
        attachments: attachments?.map((a) => ({ filename: a.filename, content: a.content, contentType: a.contentType })),
      });
    },
  };
}
