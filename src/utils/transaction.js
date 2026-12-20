import { pool } from "../config/db.js";
import { sendNotificationEmails } from "../services/mail.service.js";

// Runs fn(client) inside one database transaction: everything commits together, or
// nothing does if fn throws. Used so an admin change and its audit entry never split.
export async function transaction(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    client.pendingMail = []; // pooled clients are reused, so start clean
    const result = await fn(client);
    await client.query("COMMIT");
    // Not awaited: the caller's answer does not wait for the mail server.
    void sendNotificationEmails(client.pendingMail);
    return result;
  } catch (err) {
    client.pendingMail = [];
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
