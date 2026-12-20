import { customPlan } from "./customPlan.service.js";

/**
 * Expected graduation, read from the custom plan engine (item 13): the last term of the
 * computed plan. A prediction under the plan's stated assumptions, not a promise.
 * `status` says why there is no term when there is none.
 */
export async function expectedGraduation(studentId) {
  const plan = await customPlan(studentId);
  if (!plan) return null;

  const base = {
    credits_passed: plan.credits_passed ?? null,
    cgpa: plan.cgpa ?? null,
    needs_custom_plan: plan.needs_custom_plan,
    reasons: plan.reasons,
    assumptions: plan.assumptions ?? [],
    warnings: plan.warnings ?? [],
  };
  if (!plan.has_template) {
    return { ...base, status: "NO_PLAN", expected: null, terms_remaining: null, credits_remaining: null };
  }

  const planned = plan.terms.reduce((sum, t) => sum + t.credits, 0);
  const unplaced = plan.unplaced.reduce((sum, c) => sum + Number(c.credits ?? 0), 0);
  const last = plan.projected_graduation;
  return {
    ...base,
    status: last ? "PROJECTED" : plan.unplaced.length ? "COURSES_UNPLACED" : "CREDIT_LIMIT_UNKNOWN",
    expected: last && {
      academic_year: last.academic_year,
      term_type: last.term_type,
      graduation_year: last.academic_year,
    },
    terms_remaining: last ? plan.terms.length : null,
    credits_remaining: planned + unplaced,
  };
}
