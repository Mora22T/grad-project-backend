// Shared academic calculations used by both the student transcript and the forecast.
// Keeps one attempt per course: the one with the highest grade points. When a course is
// repeated, the highest grade counts in the CGPA (doctor, 2026-11-27; replaces the old
// bylaw Art. 22 "latest grade" rule).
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
