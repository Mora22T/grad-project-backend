import "dotenv/config";

// Settings the API reads from .env. A missing secret stops the server at startup,
// not later on the first login.

const jwtSecret = process.env.JWT_SECRET ?? "";
if (jwtSecret.length < 32) {
  throw new Error(
    "JWT_SECRET is missing or shorter than 32 characters. Set it in .env (see .env.example).",
  );
}

export const env = {
  port: Number(process.env.PORT) || 3000,
  isProduction: process.env.NODE_ENV === "production",
  // The browser address allowed to call the API with the login cookie (Vite dev server by default).
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:5173",
  jwtSecret,
  // Email copies of notifications. Unset SMTP_HOST turns them off.
  smtpHost: process.env.SMTP_HOST || "",
  smtpPort: Number(process.env.SMTP_PORT) || 1025,
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  // Only used with SMTP_USER: false = STARTTLS (port 587), true = TLS from the start (port 465).
  smtpSecure: process.env.SMTP_SECURE === "true",
  // When set, every notification email goes to this one address (demo and testing).
  mailToOverride: process.env.MAIL_TO_OVERRIDE || "",
  mailFrom: process.env.MAIL_FROM || "ACOPS <no-reply@acops.local>",
  mailDomain: process.env.MAIL_DOMAIN || "acops.local",
  // Where links in emails point (the frontend).
  appUrl: process.env.APP_URL || process.env.CORS_ORIGIN || "http://localhost:5173",
  // The one password every student signs in with (doctor's decision, 2026-12-07). Optional
  // at startup: staff sign-in works without it; student sign-in answers 503 until it is set.
  studentPassword: process.env.STUDENT_PASSWORD ?? "",
};
