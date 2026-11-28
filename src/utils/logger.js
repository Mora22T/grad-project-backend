import "dotenv/config";
import pino from "pino";

// One logger for the API, the database layer and the browser reports.
// JSON lines to logs/app.log (one file a day, 14 kept) and to the terminal
// (readable in development). Secrets never reach a log line: see `redact`.

const isProduction = process.env.NODE_ENV === "production";
// node --test sets NODE_TEST_CONTEXT in the test processes: keep their output clean.
const isTest = Boolean(process.env.NODE_TEST_CONTEXT);
const level = process.env.LOG_LEVEL || (isTest ? "silent" : "info");

function transport() {
  if (isTest || level === "silent") return undefined;
  const targets = [
    {
      target: "pino-roll",
      level,
      options: {
        file: process.env.LOG_FILE || "logs/app.log",
        frequency: "daily",
        dateFormat: "yyyy-MM-dd",
        limit: { count: 14 },
        mkdir: true,
      },
    },
    isProduction
      ? { target: "pino/file", level, options: { destination: 1 } }
      : {
          target: "pino-pretty",
          level,
          options: { colorize: true, translateTime: "SYS:HH:MM:ss", ignore: "pid,hostname" },
        },
  ];
  return pino.transport({ targets });
}

export const logger = pino(
  {
    level,
    base: { service: "acops-api" },
    redact: {
      paths: [
        "req.headers.cookie",
        "req.headers.authorization",
        'res.headers["set-cookie"]',
        "*.password",
        "*.currentPassword",
        "*.newPassword",
        "*.token",
      ],
      censor: "[redacted]",
    },
  },
  transport(),
);
