import { getAcademicRecord } from "./student.service.js";
import { getStudyPlan } from "./adminStudyPlans.service.js";
import { loadStudent } from "./studentPlan.service.js";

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
  const totals = Object.fromEntries(Object.keys(RANK).map((k) => [k, 0]));
  const credits = { passed: 0, registered: 0 };
  const mark = (slot) => {
    let progress;
    if (slot.slot_kind === "course") {
      progress = courseProgress(byCourse.get(slot.course_id));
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
  };
}
