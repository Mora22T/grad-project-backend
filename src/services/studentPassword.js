import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "../config/env.js";

// The first password of a student, before they choose their own: a prefix from the server's
// settings plus the last 4 characters of the university ID (prefix + 123456789 = prefix + "6789").
// It is never stored: a student with no password of their own is checked against it, and the
// day they change their password it stops working.

export const studentPasswordConfigured = () => env.studentPasswordPrefix.length >= 4;

export function defaultStudentPassword(universityId) {
  return env.studentPasswordPrefix + String(universityId).trim().slice(-4);
}

// Constant-time comparison.
export function isDefaultStudentPassword(universityId, given) {
  const a = createHash("sha256").update(String(given)).digest();
  const b = createHash("sha256").update(defaultStudentPassword(universityId)).digest();
  return timingSafeEqual(a, b);
}
