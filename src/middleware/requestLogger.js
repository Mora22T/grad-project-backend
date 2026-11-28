import { randomUUID } from "node:crypto";
import { pinoHttp } from "pino-http";
import { logger } from "../utils/logger.js";

// A short id the browser can echo back, so its reports join the right request.
const REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

// One log line per API request: method, path, status, time, user id and request id.
// The request id is also sent back as X-Request-Id. Bodies and query strings are not logged.
export const requestLogger = pinoHttp({
  logger,
  genReqId(req, res) {
    const incoming = req.headers["x-request-id"];
    const id = typeof incoming === "string" && REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader("X-Request-Id", id);
    return id;
  },
  customLogLevel(req, res, err) {
    if (err || res.statusCode >= 500) return "error";
    if (res.statusCode >= 400) return "warn";
    return "info";
  },
  customProps: (req) => ({ userId: req.user?.id ?? null }),
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, path: req.url.split("?")[0] }),
    res: (res) => ({ status: res.statusCode }),
  },
  // The health check runs often and says nothing.
  autoLogging: { ignore: (req) => req.url === "/health" },
});
