import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

// Email copies of notifications (doctor meeting 2026-12-07). Sent through an SMTP server on
// localhost (Mailpit in development). With SMTP_HOST unset, nothing is sent.
//
// Assumption: no account has a stored email address, so the recipient is <username>@MAIL_DOMAIN.
// A development server catches every address; real delivery needs an email column first.

let transport;
const getTransport = () =>
  (transport ??= nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: false,
    ignoreTLS: true,
  }));

// Sends one email per notification row, after the change has committed. Never throws: a mail
// server that is down must not undo or fail the change that was saved.
export async function sendNotificationEmails(rows) {
  if (!env.smtpHost || !rows.length) return;
  for (const row of rows) {
    try {
      await getTransport().sendMail({
        from: env.mailFrom,
        to: `${row.username}@${env.mailDomain}`,
        subject: row.title,
        text: [row.body, row.link ? `${env.appUrl}${row.link}` : null]
          .filter(Boolean)
          .join("\n\n"),
      });
    } catch (err) {
      logger.warn(
        { err: err.message, userId: row.user_id },
        "Notification email not sent",
      );
    }
  }
}
