import { getAcademicRecord } from "./student.service.js";
import { getStudyPlan } from "./adminStudyPlans.service.js";
import { loadStudent } from "./studentPlan.service.js";
import { substituteSlots } from "./slotSubstitution.js";
import { query } from "../config/db.js";

// The student's plan sheet as the admin plan grid shows it (same shape), with each slot marked by what the
// student did: passed, registered (in the current term, no grade yet), failed, withdrawn, unresolved or not_taken
// (doctor meeting, 2026-12-07). Reads the whole record, no cutoff term.
// An elective box is passed when enough of its pool courses are passed; its taken courses are listed.

const RANK = { passed: 5, registered: 4, unresolved: 3, failed: 2, withdrawn: 1, not_taken: 0 };
const STATE = { active: "registered" };

function courseProgress(attempts) {
  if (!attempts?.length) return { status: "not_taken", attempts: 0, letter: null };
  const states = attempts.map((a) => STATE[a.attempt_state] ?? a.attempt_state);
  const passed = attempts.find((a) => a.attempt_state === "passed");
  const last = attempts.at(-1);
  const status = states.includes("passed")
    ? "passed"
    : (STATE[last.attempt_state] ?? last.attempt_state);
  return { status, attempts: attempts.length, letter: (passed ?? last).letter ?? null };
}

export async function studentPlanProgress(studentId) {
  const student = await loadStudent(studentId);
  if (!student) return null;
  const plan = student.plan_template_id ? await getStudyPlan(student.plan_template_id) : null;
  const record = await getAcademicRecord(studentId);
  const byCourse = new Map();
  for (const term of record.terms) {
    for (const c of term.courses) {
      if (!byCourse.has(c.course_id)) byCourse.set(c.course_id, []);
      byCourse.get(c.course_id).push(c);
    }
  }
  const passedIds = new Set(
    [...byCourse].filter(([, list]) => list.some((a) => a.attempt_state === "passed")).map(([id]) => id),
  );
  const acceptedRows = student.bylaw_id
    ? (
        await query(
          `SELECT sac.slot_course_id::int AS slot_course_id, sac.accepted_course_id::int AS accepted_course_id
             FROM slot_accepted_course sac JOIN course sc ON sc.id = sac.slot_course_id
            WHERE sc.bylaw_id = $1 ORDER BY sac.slot_course_id, sac.position`,
          [student.bylaw_id],
        )
      ).rows
    : [];
  const accepted = new Map();
  for (const row of acceptedRows) accepted.set(row.slot_course_id, [...(accepted.get(row.slot_course_id) ?? []), row]);
  const allSlots = [...(plan?.terms ?? []).flatMap((x) => x.slots), ...(plan?.extra_slots ?? [])];
  const covered = substituteSlots(
    allSlots.filter((s) => s.slot_kind === "course").map((s) => s.course_id),
    passedIds,
    accepted,
  );
  const lastOf = (id) => byCourse.get(id)?.find((a) => a.attempt_state === "passed");
  const totals = Object.fromEntries(Object.keys(RANK).map((k) => [k, 0]));
  const credits = { passed: 0, registered: 0 };
  const mark = (slot) => {
    let progress;
    if (slot.slot_kind === "course") {
      progress = courseProgress(byCourse.get(slot.course_id));
      const by = covered.get(slot.course_id);
      // Filled by another passed course of the slot's category: shown as passed, naming that course.
      if (by != null && progress.status !== "passed") {
        const a = lastOf(by);
        progress = { status: "passed", attempts: progress.attempts, letter: a.letter ?? null, via: { course_id: by, code: a.code } };
      }
    } else {
      const taken = slot.pool_courses
        .map((c) => ({ code: c.code, ...courseProgress(byCourse.get(c.id)) }))
        .filter((c) => c.status !== "not_taken");
      const passedCount = taken.filter((c) => c.status === "passed").length;
      const best = taken.reduce((a, c) => (RANK[c.status] > RANK[a] ? c.status : a), "not_taken");
      progress = {
        status: passedCount >= Number(slot.choose_count ?? 1) ? "passed" : best,
        attempts: taken.reduce((s, c) => s + c.attempts, 0),
        letter: null,
        taken,
      };
    }
    totals[progress.status] += 1;
    if (progress.status === "passed") credits.passed += Number(slot.credits ?? 0);
    if (progress.status === "registered") credits.registered += Number(slot.credits ?? 0);
    return { ...slot, progress };
  };
  const terms = (plan?.terms ?? []).map((t) => ({ ...t, slots: t.slots.map(mark) }));
  const extra_slots = (plan?.extra_slots ?? []).map(mark);
  // Passed courses that fill no slot: not on the sheet, not in a pool of the sheet, not used to fill a category slot.
  const onSheet = new Set();
  for (const s of allSlots) {
    if (s.slot_kind === "course") onSheet.add(s.course_id);
    else for (const c of s.pool_courses ?? []) onSheet.add(c.id);
  }
  const usedAsFill = new Set(covered.values());
  const unmatched_passed = [...passedIds]
    .filter((id) => !onSheet.has(id) && !usedAsFill.has(id) && Number(lastOf(id).credits) > 0)
    .map((id) => lastOf(id))
    .map((a) => ({ course_id: a.course_id, code: a.code, title: a.title, credits: a.credits, letter: a.letter ?? null }))
    .sort((a, b) => String(a.code).localeCompare(String(b.code)));
  return {
    has_template: Boolean(plan),
    source_sheet: student.source_sheet ?? null,
    graduation_credits: student.graduation_credits,
    credits_passed_on_sheet: credits.passed,
    credits_registered_on_sheet: credits.registered,
    credits_passed: record.summary.credits_passed,
    counts: totals,
    terms,
    extra_slots,
    unmatched_passed,
  };
}
