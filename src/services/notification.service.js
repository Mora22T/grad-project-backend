import { query } from "../config/db.js";
import { AppError } from "../utils/AppError.js";

// In-app notifications. Producers call notify() inside the transaction of the change they
// announce, so a notification exists only if the change was saved. Users only ever read,
// mark or dismiss their own rows.

const COLUMNS = `id::int AS id, user_id::int AS user_id, type, severity, title, body, link,
  params, read_at IS NOT NULL AS is_read, read_at, created_at`;

// Writes one notification for each user id (duplicates and nulls are skipped).
export async function notify(
  client,
  userIds,
  { type, severity = "info", title, body, link = null, params = {} },
) {
  const ids = [...new Set(userIds.filter((id) => id != null).map(Number))];
  if (!ids.length) return;
  const { rows } = await client.query(
    `WITH new AS (
       INSERT INTO notification (user_id, type, severity, title, body, link, params)
       SELECT unnest($1::bigint[]), $2, $3, $4, $5, $6, $7::jsonb RETURNING user_id)
     SELECT u.id::int AS user_id, u.username FROM new JOIN app_user u ON u.id = new.user_id`,
    [ids, type, severity, title, body, link, JSON.stringify(params)],
  );
  // Emailed by transaction() once the change commits, never before.
  (client.pendingMail ??= []).push(...rows.map((row) => ({ ...row, title, body, link })));
}

// The active accounts with this role.
export async function userIdsWithRole(client, role) {
  const { rows } = await client.query(
    "SELECT id::int AS id FROM app_user WHERE role = $1 AND is_active",
    [role],
  );
  return rows.map((row) => row.id);
}

// The account of a student, if they have signed in once (accounts are created then).
export async function studentUserId(client, studentId) {
  const { rows } = await client.query(
    "SELECT id::int AS id FROM app_user WHERE student_id = $1 AND is_active",
    [studentId],
  );
  return rows[0]?.id ?? null;
}

// Who a decision on one forecast row affects: the signed-in students with a positive p in it, and
// how many assigned students each advisor has among them. Students who never signed in have no
// account yet, so they are not notified (their advisor still hears).
export async function decisionAudiences(client, forecastId) {
  const { rows: students } = await client.query(
    `SELECT DISTINCT u.id::int AS user_id
       FROM forecast_line l JOIN app_user u ON u.student_id = l.student_id AND u.is_active
      WHERE l.offering_forecast_id = $1 AND NOT l.is_unresolved AND l.p > 0`,
    [forecastId],
  );
  const { rows: advisors } = await client.query(
    `SELECT a.advisor_user_id::int AS user_id, count(*)::int AS student_count
       FROM forecast_line l JOIN advisor_assignment a ON a.student_id = l.student_id
       JOIN app_user adv ON adv.id = a.advisor_user_id AND adv.is_active
      WHERE l.offering_forecast_id = $1 AND NOT l.is_unresolved AND l.p > 0
      GROUP BY a.advisor_user_id`,
    [forecastId],
  );
  return { studentUserIds: students.map((r) => r.user_id), advisors };
}

// "fall 2026" -> "Fall 2026", for the text shown to people.
export const termLabel = (termType, year) =>
  `${termType[0].toUpperCase()}${termType.slice(1)} ${year}`;

// GET /api/notifications: the signed-in user's, newest first. The counts cover everything
// the user has not dismissed, whatever the filters.
export async function listNotifications(
  userId,
  { q, type, severity, is_read, page, page_size },
) {
  const where = ["user_id = $1", "dismissed_at IS NULL"];
  const params = [userId];
  if (q) {
    params.push(q);
    const n = params.length;
    where.push(
      `(position(lower($${n}) IN lower(title)) > 0 OR position(lower($${n}) IN lower(body)) > 0)`,
    );
  }
  if (type) {
    params.push(type);
    where.push(`type = $${params.length}`);
  }
  if (severity) {
    params.push(severity.split(",").map((s) => s.trim()));
    where.push(`severity = ANY($${params.length}::text[])`);
  }
  if (is_read !== undefined)
    where.push(is_read ? "read_at IS NOT NULL" : "read_at IS NULL");
  const [list, total, counts, byType] = await Promise.all([
    query(
      `SELECT ${COLUMNS} FROM notification WHERE ${where.join(" AND ")}
        ORDER BY created_at DESC, id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, page_size, (page - 1) * page_size],
    ),
    query(
      `SELECT count(*)::int AS n FROM notification WHERE ${where.join(" AND ")}`,
      params,
    ),
    query(
      `SELECT count(*) FILTER (WHERE read_at IS NULL)::int AS unread,
              count(*) FILTER (WHERE read_at IS NULL AND severity IN ('warning', 'action_required'))::int AS action_required,
              count(*) FILTER (WHERE read_at IS NULL AND type = 'conflict')::int AS conflicts
         FROM notification WHERE user_id = $1 AND dismissed_at IS NULL`,
      [userId],
    ),
    query(
      `SELECT type, count(*)::int AS n FROM notification
        WHERE user_id = $1 AND dismissed_at IS NULL GROUP BY type ORDER BY type`,
      [userId],
    ),
  ]);
  return {
    items: list.rows,
    total: total.rows[0].n,
    page,
    page_size,
    unread_count: counts.rows[0].unread,
    action_required_count: counts.rows[0].action_required,
    conflict_count: counts.rows[0].conflicts,
    counts_by_type: Object.fromEntries(byType.rows.map((r) => [r.type, r.n])),
    types: byType.rows.map((r) => r.type),
  };
}

const notFound = () => new AppError(404, "NOT_FOUND", "Notification not found.");

// POST /api/notifications/:id/read: idempotent. Another user's notification is a 404.
export async function markRead(userId, id) {
  const { rows } = await query(
    `UPDATE notification SET read_at = COALESCE(read_at, now())
      WHERE id = $1 AND user_id = $2 AND dismissed_at IS NULL RETURNING ${COLUMNS}`,
    [id, userId],
  );
  if (!rows[0]) throw notFound();
  return rows[0];
}

// POST /api/notifications/read-all
export async function markAllRead(userId) {
  const { rowCount } = await query(
    "UPDATE notification SET read_at = now() WHERE user_id = $1 AND read_at IS NULL AND dismissed_at IS NULL",
    [userId],
  );
  return { updated: rowCount, unread_count: 0 };
}

// POST /api/notifications/:id/dismiss: hides the user's own row, nobody else's.
export async function dismiss(userId, id) {
  const { rowCount } = await query(
    "UPDATE notification SET dismissed_at = COALESCE(dismissed_at, now()) WHERE id = $1 AND user_id = $2",
    [id, userId],
  );
  if (!rowCount) throw notFound();
  return { id, dismissed: true };
}
