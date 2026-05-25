import nodemailer from "nodemailer";
import { env } from "../config.js";

export async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
}) {
  if (!env.SMTP_URL) throw new Error("SMTP_URL is not configured");
  const from = (env.SMTP_FROM || "").trim();
  if (!from) throw new Error("SMTP_FROM is not configured");

  const transport = nodemailer.createTransport(env.SMTP_URL);
  await transport.sendMail({
    from,
    to: opts.to,
    subject: opts.subject,
    html: opts.html,
  });
}

