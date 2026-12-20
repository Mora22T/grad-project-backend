// Which passed course fills which category slot (table slot_accepted_course). Slots are read in sheet order; a slot
// already passed under its own code needs none; each accepted course fills at most one slot; an accepted course that
// is itself a sheet slot is never taken from there. Returns Map(slotCourseId -> acceptedCourseId).
export function substituteSlots(slotCourseIds, passedIds, accepted) {
  const onSheet = new Set(slotCourseIds);
  const used = new Set();
  const filled = new Map();
  for (const slotId of slotCourseIds) {
    if (passedIds.has(slotId) || filled.has(slotId)) continue;
    const pick = (accepted.get(slotId) ?? []).find(
      (row) => passedIds.has(row.accepted_course_id) && !used.has(row.accepted_course_id) && !onSheet.has(row.accepted_course_id),
    );
    if (!pick) continue;
    used.add(pick.accepted_course_id);
    filled.set(slotId, pick.accepted_course_id);
  }
  return filled;
}
