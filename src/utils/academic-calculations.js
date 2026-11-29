// Shared academic calculations used by both the student transcript and forecast.
// The doctor confirmed on 2026-11-27 that the highest grade counts for CGPA.
export function bestAttemptPerCourse(attempts) {
  const best = new Map();
  for (const row of attempts) {
    if (row.grade_points == null) continue;
    const kept = best.get(row.course_id);
    if (!kept || Number(row.grade_points) > Number(kept.grade_points)) {
      best.set(row.course_id, row);
    }
  }
  return [...best.values()];
}
