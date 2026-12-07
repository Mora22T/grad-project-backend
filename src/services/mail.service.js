import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import { logger } from "../utils/logger.js";

// Email copies of notifications (doctor meeting 2026-12-07). Sent through an SMTP server on
// localhost (Mailpit in development). With SMTP_HOST unset, nothing is sent.
//
// Assumption: no account has a stored email address, so the recipient is <username>@MAIL_DOMAIN.
// MAIL_TO_OVERRIDE sends every email to one address instead (no account has an email yet).
// A development server catches every address; real delivery needs an email column first.

// Local server (Mailpit): plain, no login. With SMTP_USER: login and TLS (STARTTLS on 587).
// The transport is rebuilt when the settings change.
let transport;
let transportKey;
const getTransport = () => {
  const key = [env.smtpHost, env.smtpPort, env.smtpUser, env.smtpSecure].join("|");
  if (transport && key === transportKey) return transport;
  transportKey = key;
  transport = nodemailer.createTransport(
    env.smtpUser
      ? {
          host: env.smtpHost,
          port: env.smtpPort,
          secure: env.smtpSecure,
          requireTLS: !env.smtpSecure,
          auth: { user: env.smtpUser, pass: env.smtpPass },
        }
      : { host: env.smtpHost, port: env.smtpPort, secure: false, ignoreTLS: true },
  );
  return transport;
};

// Sends one email per notification row, after the change has committed. Never throws: a mail
// server that is down must not undo or fail the change that was saved.
export async function sendNotificationEmails(rows) {
  if (!env.smtpHost || !rows.length) return;
  for (const row of rows) {
    try {
      await getTransport().sendMail({
        from: env.mailFrom,
        to: env.mailToOverride || `${row.username}@${env.mailDomain}`,
        // With the override, the subject names who the notice was really for.
        subject: env.mailToOverride ? `[to: ${row.username}] ${row.title}` : row.title,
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
