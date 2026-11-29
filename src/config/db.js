import "dotenv/config";
import pg from "pg";
import { logger } from "../utils/logger.js";

const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL is not set. Copy .env.example to .env and fill in the connection string.",
  );
}

export const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Queries slower than this are logged as warnings.
const SLOW_QUERY_MS = process.env.SLOW_QUERY_MS ? Number(process.env.SLOW_QUERY_MS) : 200;
const dbLog = logger.child({ component: "db" });

// First line of the SQL, shortened. Parameters are never logged: they can hold student data.
function sqlLabel(config) {
  const text = typeof config === "string" ? config : config?.text ?? "";
  return text.trim().split("\n")[0].slice(0, 120);
}

function logQuery(config, started, err, result) {
  const ms = Math.round(performance.now() - started);
  if (err) {
    dbLog.error({ ms, code: err.code, sql: sqlLabel(config), err: err.message }, "query failed");
  } else if (ms >= SLOW_QUERY_MS) {
    dbLog.warn({ ms, rows: result?.rowCount, sql: sqlLabel(config) }, "slow query");
  }
}

// Times every query on every pooled client. pool.query calls client.query with a
// callback and transactions call it with a promise, so both styles are covered.
pool.on("connect", (client) => {
  const run = client.query.bind(client);
  client.query = (config, values, callback) => {
    const started = performance.now();
    const cb = typeof values === "function" ? values : callback;
    if (typeof cb === "function") {
      const wrapped = (err, result) => {
        logQuery(config, started, err, result);
        cb(err, result);
      };
      return typeof values === "function" ? run(config, wrapped) : run(config, values, wrapped);
    }
    return run(config, values).then(
      (result) => {
        logQuery(config, started, null, result);
        return result;
      },
      (err) => {
        logQuery(config, started, err);
        throw err;
      },
    );
  };
});

pool.on("error", (err) => {
  dbLog.error({ err: err.message }, "idle database client error");
});

export function query(text, params) {
  return pool.query(text, params);
}

export default pool;
