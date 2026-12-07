import { query } from "../config/db.js";
import { publish } from "./realtime.service.js";
import { AppError } from "../utils/AppError.js";

// Direct messages. Allowed pairs: student-advisor (the student's assigned advisor only),
// advisor-coordinator, coordinator-admin, advisor-admin. The rule is checked on every send;
// reading old messages stays possible after a pair stops being allowed.

// Accounts `me` may message. $1 = my id, $2 = my role, $3 = my student id.
const CONTACT_SQL = `
  SELECT u.id::int AS id, u.role, COALESCE(u.full_name, u.username) AS name
  FROM app_user u
  WHERE u.is_active AND u.id <> $1 AND (
    ($2 = 'student' AND u.role = 'advisor' AND EXISTS (
       SELECT 1 FROM advisor_assignment a
       JOIN student s ON s.id = a.student_id
       WHERE a.student_id = $3 AND a.advisor_user_id = u.id AND s.status = 'active'))
    OR ($2 = 'advisor' AND u.role IN ('coordinator', 'admin'))
    OR ($2 = 'advisor' AND u.role = 'student' AND EXISTS (
       SELECT 1 FROM advisor_assignment a
       JOIN student s ON s.id = a.student_id
       WHERE a.student_id = u.student_id AND a.advisor_user_id = $1 AND s.status = 'active'))
    OR ($2 = 'coordinator' AND u.role IN ('advisor', 'admin'))
    OR ($2 = 'admin' AND u.role IN ('advisor', 'coordinator'))
  )`;

const contactArgs = (me) => [me.id, me.role, me.student_id ?? null];

export async function listContacts(me) {
  const { rows } = await query(`${CONTACT_SQL} ORDER BY u.role, name`, contactArgs(me));
  return { items: rows };
}

// Everyone I have exchanged messages with, newest conversation first.
export async function listConversations(me) {
  const { rows } = await query(
    `WITH mine AS (
       SELECT m.*, CASE WHEN m.sender_id = $1 THEN m.recipient_id ELSE m.sender_id END AS other_id
       FROM chat_message m WHERE m.sender_id = $1 OR m.recipient_id = $1
     ), last AS (
       SELECT DISTINCT ON (other_id) other_id, id, body, created_at, sender_id = $1 AS mine
       FROM mine ORDER BY other_id, id DESC
     ), unread AS (
       SELECT sender_id AS other_id, count(*)::int AS n
       FROM chat_message WHERE recipient_id = $1 AND read_at IS NULL GROUP BY sender_id
     )
     SELECT u.id::int AS user_id, u.role, COALESCE(u.full_name, u.username) AS name,
            l.id::int AS last_id, l.body AS last_body, l.created_at AS last_at, l.mine AS last_mine,
            COALESCE(x.n, 0) AS unread_count
     FROM last l JOIN app_user u ON u.id = l.other_id
     LEFT JOIN unread x ON x.other_id = l.other_id
     ORDER BY l.id DESC`,
    [me.id],
  );
  return {
    unread_total: rows.reduce((sum, r) => sum + r.unread_count, 0),
    items: rows.map((r) => ({
      user: { id: r.user_id, role: r.role, name: r.name },
      last_message: { id: r.last_id, body: r.last_body, created_at: r.last_at, mine: r.last_mine },
      unread_count: r.unread_count,
    })),
  };
}

async function otherUser(id) {
  const { rows } = await query(
    "SELECT id::int AS id, role, COALESCE(full_name, username) AS name FROM app_user WHERE id = $1",
    [id],
  );
  if (!rows[0]) throw new AppError(404, "NOT_FOUND", "No such user.");
  return rows[0];
}

// The last `limit` messages of one conversation, oldest first; `before` pages further back.
export async function listMessages(me, withId, { before, limit }) {
  const user = await otherUser(withId);
  const { rows } = await query(
    `SELECT id::int AS id, sender_id = $1 AS mine, body, created_at, read_at
     FROM chat_message
     WHERE ((sender_id = $1 AND recipient_id = $2) OR (sender_id = $2 AND recipient_id = $1))
       AND ($3::bigint IS NULL OR id < $3)
     ORDER BY id DESC LIMIT $4`,
    [me.id, withId, before ?? null, limit + 1],
  );
  const has_more = rows.length > limit;
  return { user, has_more, items: rows.slice(0, limit).reverse() };
}

export async function sendMessage(me, { to, body }) {
  const { rows: allowed } = await query(`${CONTACT_SQL} AND u.id = $4`, [...contactArgs(me), to]);
  if (!allowed[0]) {
    throw new AppError(403, "CHAT_NOT_ALLOWED", "You cannot send messages to this user.");
  }
  const { rows } = await query(
    `INSERT INTO chat_message (sender_id, recipient_id, body) VALUES ($1, $2, $3)
     RETURNING id::int AS id, true AS mine, body, created_at, read_at`,
    [me.id, to, body],
  );
  publish([to, me.id], "message", { ...rows[0], mine: undefined, from: Number(me.id), to });
  return rows[0];
}

// Marks what `withId` sent me as read.
export async function markConversationRead(me, withId) {
  await otherUser(withId);
  const { rowCount } = await query(
    `UPDATE chat_message SET read_at = now()
     WHERE recipient_id = $1 AND sender_id = $2 AND read_at IS NULL`,
    [me.id, withId],
  );
  if (rowCount) publish([withId], "read", { by: Number(me.id) });
  return { updated: rowCount };
}
