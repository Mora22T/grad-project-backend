import { query } from "../config/db.js";
import { getAcademicRecord } from "./student.service.js";
import { buildStudentPlan, resolvePlanningTerm } from "./studentPlan.service.js";

// Add/drop check (doctor meeting 2026-12-07, item 11). Read-only: it takes the courses a
// student would add and drop in the term they are registered in, and says whether the
// resulting credit load stays inside the credit limit. It reuses the plan service's cap
// (the same matched credit_limit row the forecast uses). It writes nothing and adds no
// rule of its own. Who approves an add/drop is not decided (BRIEF §6), so there is no
// request or approval here.

// The term the student is registered in now: their newest term with a blank grade
// (state `active`). With none, the planning term.
async function registrationTerm(record) {
  const current = record.terms.find((t) =>
    t.courses.some((c) => c.attempt_state === "active"),
  );
  if (current) {
    const { rows } = await query(
      "SELECT id::int AS id, academic_year, term_type FROM academic_term WHERE id = $1",
      [current.term.id],
    );
    return rows[0];
  }
  return resolvePlanningTerm(null);
}

const counts = (course) => course?.counts_toward_registration_cap !== false;

export async function checkAddDrop(studentId, { add = [], drop = [] }) {
  const record = await getAcademicRecord(studentId);
  const term = await registrationTerm(record);
  const plan = term ? await buildStudentPlan(studentId, term) : null;
  if (!plan) return null;

  const registered = (
    record.terms.find((t) => t.term.id === term.id)?.courses ?? []
  ).filter((c) => c.attempt_state === "active");
  const registeredIds = new Set(registered.map((c) => c.course_id));
  const creditsOf = (id) => Number(plan.bylaw.courses.get(id)?.credits ?? 0);
  const load = (ids) =>
    [...ids].reduce(
      (sum, id) =>
        counts(plan.bylaw.courses.get(id)) ? sum + creditsOf(id) : sum,
      0,
    );

  const problems = [];
  const warnings = [];
  const addIds = [...new Set(add)];
  const dropIds = [...new Set(drop)];
  const row = (id) => {
    const course = plan.bylaw.courses.get(id);
    return { course_id: id, course_code: course?.code ?? null, credits: course?.credits ?? null };
  };

  for (const id of dropIds) {
    if (!registeredIds.has(id))
      problems.push({ code: "NOT_REGISTERED", ...row(id) });
  }
  for (const id of addIds) {
    const course = plan.bylaw.courses.get(id);
    if (!course) problems.push({ code: "UNKNOWN_COURSE", course_id: id });
    else if (registeredIds.has(id) && !dropIds.includes(id))
      problems.push({ code: "ALREADY_REGISTERED", ...row(id) });
    else if (plan.passed.has(id))
      problems.push({ code: "ALREADY_PASSED", ...row(id) });
    else {
      const { eligibility } = plan.evaluate(id);
      if (eligibility === "not_eligible")
        problems.push({ code: "REQUISITES_NOT_MET", ...row(id) });
      else if (eligibility === "unresolved")
        warnings.push({ code: "REQUISITES_UNRESOLVED", ...row(id) });
    }
  }

  const after = new Set(registeredIds);
  for (const id of dropIds) after.delete(id);
  for (const id of addIds) if (plan.bylaw.courses.has(id)) after.add(id);
  const before = load(registeredIds);
  const afterCredits = load(after);
  const { max_credits: max, min_credits: min } = plan.credit_limit;

  if (max == null) warnings.push({ code: "CREDIT_LIMIT_UNKNOWN" });
  else if (afterCredits > Number(max))
    problems.push({ code: "EXCEEDS_CREDIT_LIMIT", max_credits: Number(max) });
  if (min != null && afterCredits < Number(min))
    problems.push({ code: "BELOW_MINIMUM_LOAD", min_credits: Number(min) });

  return {
    academic_term_id: term.id,
    term_type: term.term_type,
    academic_year: term.academic_year,
    // What the student is registered in now: the screen offers these as the courses to drop.
    registered: registered.map((c) => ({ ...row(c.course_id), title: plan.bylaw.courses.get(c.course_id)?.title ?? null })),
    // Courses the plan still owes for this term and that are not registered: what to offer as "add".
    addable: plan.items
      .filter((i) => !registeredIds.has(i.course_id))
      .map(({ course_id, code, title, credits, eligibility }) => ({ course_id, course_code: code, title, credits, eligibility })),
    registered_credits: before,
    credits_after: afterCredits,
    credit_limit: plan.credit_limit,
    // Null when the limit is unknown: an unknown is never read as allowed.
    allowed: problems.length ? false : max == null ? null : true,
    problems,
    warnings,
  };
}
