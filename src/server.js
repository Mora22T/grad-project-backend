import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { logger } from "./utils/logger.js";

// Starts the API (npm start / npm run dev).
createApp().listen(env.port, () => {
  logger.info(`ACOPS API listening on http://localhost:${env.port}`);
});
