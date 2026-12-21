import {
  getAdvisorIntent,
  getIntentCounts,
  getStudentIntent,
  intentBodySchema,
  intentCountsQuerySchema,
  intentQuerySchema,
  putAdvisorIntent,
  putStudentIntent,
} from "../controllers/courseIntent.controller.js";
import { Router } from "express";
import {
  advisorSignup,
  advisorSignupSchema,
  login,
  loginSchema,
  logout,
  lookupSchema,
  me,
  changePasswordSchema,
  onboarding,
  onboardingSchema,
  signup,
  signupLookup,
  signupSchema,
  studentLogin,
  studentLoginSchema,
  updatePassword,
} from "../controllers/auth.controller.js";
import {
  assignSchema,
  assignmentStudentsQuerySchema,
  getAdvisors,
  getAssignmentStudents,
  postUnassign,
  putAssignments,
  unassignSchema,
} from "../controllers/advisorAssignment.controller.js";
import {
  anyListQuerySchema,
  getEmptyList,
  getImportById,
  getImportIssues,
  getImports,
  getImportsSummary,
  getNothing,
  getRegistrationById,
  getRegistrations,
  getSnapshots,
  getUniversityDataSummary,
  importIssuesQuerySchema,
  importsQuerySchema,
  patchImportIssue,
  postNotAvailable,
  registrationsQuerySchema,
  reviewIssueSchema,
  snapshotsQuerySchema,
} from "../controllers/adminUniversityData.controller.js";
import {
  auditExportSchema,
  auditQuerySchema,
  auditSummarySchema,
  getAuditEvent,
  getAuditEvents,
  getAuditExport,
  getAuditSummary,
} from "../controllers/adminAudit.controller.js";
import {
  createSlotSchema,
  deleteSlot,
  getElectivePools,
  getStudyPlanById,
  getStudyPlans,
  getStudyPlansSummary,
  patchSlot,
  poolsQuerySchema,
  postSlot,
  studyPlansQuerySchema,
  updateSlotSchema,
} from "../controllers/adminStudyPlans.controller.js";
import {
  createProgramSchema,
  createTrackSchema,
  getProgramById,
  getPrograms,
  getProgramsSummary,
  getTracks,
  patchProgram,
  patchTrack,
  postProgram,
  postTrack,
  programsQuerySchema,
  tracksQuerySchema,
  updateProgramSchema,
  updateTrackSchema,
} from "../controllers/adminPrograms.controller.js";
import {
  getGradeScaleById,
  getGradeScales,
  getGradeScalesSummary,
  gradeScalesQuerySchema,
  patchGradeScale,
  putGradeEntries,
  replaceEntriesSchema,
  updateGradeScaleSchema,
} from "../controllers/adminGradeScales.controller.js";
import {
  coursesQuerySchema,
  createCourseSchema,
  deleteRequisite,
  getCourseById,
  getCourses,
  getCoursesSummary,
  getRequisites,
  patchCourse,
  postCourse,
  postRequisite,
  requisiteSchema,
  requisitesQuerySchema,
  updateCourseSchema,
} from "../controllers/adminCourses.controller.js";
import {
  createTermSchema,
  getTermById,
  getTerms,
  getTermsSummary,
  patchTerm,
  postTerm,
  termsQuerySchema,
  updateTermSchema,
} from "../controllers/adminTerms.controller.js";
import {
  bylawsQuerySchema,
  createBylawSchema,
  getBylawById,
  getBylaws,
  getBylawsSummary,
  patchBylaw,
  postBylaw,
  removeBylaw,
  updateBylawSchema,
} from "../controllers/adminBylaws.controller.js";
import {
  createDataGapSchema,
  patchDataGap,
  postDataGap,
  updateDataGapSchema,
  createCreditLimitSchema,
  deleteCreditLimit,
  patchCreditLimit,
  postCreditLimit,
  postCreditLimitOrder,
  reorderCreditLimitsSchema,
  updateCreditLimitSchema,
  creditLimitsQuerySchema,
  dataGapsQuerySchema,
  getCreditLimits,
  getCreditLimitsSummary,
  getDataGapById,
  getDataGaps,
  getDataGapsSummary,
  getDashboard,
  createUserSchema,
  getUsers,
  getUsersSummary,
  patchStudentStatus,
  patchUser,
  postUser,
  studentStatusSchema,
  updateUserSchema,
  usersQuerySchema,
} from "../controllers/admin.controller.js";
import {
  decisionSchema,
  getDecisions,
  listQuerySchema,
  putDecision,
} from "../controllers/offeringDecision.controller.js";
import {
  getRulesTemplate,
  postRulesImport,
  rulesImportSchema,
} from "../controllers/rulesImport.controller.js";
import {
  academicData,
  expectedOfferingsQuerySchema,
  getExpectedOffering,
  getExpectedOfferings,
  addDropSchema,
  checkMyAddDrop,
  getMySavedPlan,
  addDropRequestSchema,
  postAddDropRequest,
  getMyAddDropRequests,
  cancelAddDropRequest,
  getMyCustomPlan,
  getMyPlan,
  getMyCourses,
  getStudentDashboard,
  myCoursesQuerySchema,
  termQuerySchema,
} from "../controllers/student.controller.js";
import { getCoordinatorDataGaps } from "../controllers/dataGap.controller.js";
import {
  decisionHistoryQuerySchema,
  getAdvisorRules,
  getBylawReference,
  getCoordinatorTerms,
  getCourseRules,
  getDecisionHistory,
  planningTermSchema,
  putPlanningTerm,
  getStudyPlanBaseline,
  getStudyPlanBaselineTemplate,
} from "../controllers/coordinatorReads.controller.js";
import {
  createForecastRunSchema,
  forecastCoursesQuerySchema,
  forecastRunsQuerySchema,
  forecastExportQuerySchema,
  getForecastRunCourseDetail,
  getForecastRunCourses,
  getForecastRunPools,
  getForecastRunZeroWarnings,
  getForecastRunAccuracy,
  getForecastRuns,
  getForecastExport,
  getOfferableCourses,
  postForecastRun,
} from "../controllers/forecastRun.controller.js";
import {
  advisorCoursesQuerySchema,
  advisorOfferingQuerySchema,
  advisorOfferingsQuerySchema,
  advisorDashboardQuerySchema,
  advisorStudentsQuerySchema,
  getAdvisorDashboard,
  getAdvisorOffering,
  getAdvisorOfferings,
  getAdvisorStudent,
  checkAdvisorStudentAddDrop,
  savedPlanSchema,
  getAdvisorSavedPlan,
  postAdvisorSavedPlan,
  putAdvisorSavedPlan,
  deleteAdvisorSavedPlan,
  addDropRequestsQuerySchema,
  addDropDecisionSchema,
  getAddDropRequests,
  decideAddDropRequest,
  getAdvisorStudentCustomPlan,
  getAdvisorStudentExpectedGraduation,
  getAdvisorStudentPlan,
  getAdvisorStudentCourses,
  getAdvisorStudents,
} from "../controllers/advisor.controller.js";
import {
  defaultBodySchema,
  deleteOverride,
  getClassSizes,
  overrideBodySchema,
  putDefault,
  putOverride,
} from "../controllers/adminClassSizes.controller.js";
import {
  getNotifications,
  notificationsQuerySchema,
  postNotificationDismiss,
  postNotificationRead,
  postNotificationsReadAll,
} from "../controllers/notification.controller.js";
import {
  getChatContacts,
  getChatConversations,
  getChatMessages,
  messagesQuerySchema,
  postChatMessage,
  postChatRead,
  readSchema,
  sendMessageSchema,
} from "../controllers/chat.controller.js";
import { openStream } from "../services/realtime.service.js";
import { authenticate, requireRole } from "../middleware/auth.js";
import { authRateLimit } from "../middleware/rateLimit.js";
import { validate } from "../middleware/validate.js";

// All /api routes in one place. Public routes first, then the ones that need a session.
// Forecast routes are part of Backend B: coordinator-only baseline forecast runs.
export const apiRouter = Router();

// Public
apiRouter.post(
  "/auth/login",
  authRateLimit,
  validate({ body: loginSchema }),
  login,
);
apiRouter.post(
  "/auth/signup/lookup",
  authRateLimit,
  validate({ body: lookupSchema }),
  signupLookup,
);
apiRouter.post(
  "/auth/signup",
  authRateLimit,
  validate({ body: signupSchema }),
  signup,
);

apiRouter.post(
  "/auth/student-login",
  authRateLimit,
  validate({ body: studentLoginSchema }),
  studentLogin,
);
apiRouter.post(
  "/auth/signup/advisor",
  authRateLimit,
  validate({ body: advisorSignupSchema }),
  advisorSignup,
);

apiRouter.post("/auth/logout", authRateLimit, logout);

// Session required
apiRouter.get("/me", authenticate, me);
apiRouter.get(
  "/notifications",
  authenticate,
  validate({ query: notificationsQuerySchema }),
  getNotifications,
);
apiRouter.post("/notifications/read-all", authenticate, postNotificationsReadAll);
apiRouter.post("/notifications/:id/read", authenticate, postNotificationRead);
apiRouter.post("/notifications/:id/dismiss", authenticate, postNotificationDismiss);

// Chat: direct messages; who may write to whom is checked in the service.
apiRouter.get("/chat/stream", authenticate, (req, res) => openStream(req.user.id, req, res));
apiRouter.get("/chat/contacts", authenticate, getChatContacts);
apiRouter.get("/chat/conversations", authenticate, getChatConversations);
apiRouter.get("/chat/messages", authenticate, validate({ query: messagesQuerySchema }), getChatMessages);
apiRouter.post("/chat/messages", authenticate, validate({ body: sendMessageSchema }), postChatMessage);
apiRouter.post("/chat/read", authenticate, validate({ body: readSchema }), postChatRead);
apiRouter.patch(
  "/me/onboarding",
  authenticate,
  validate({ body: onboardingSchema }),
  onboarding,
);
apiRouter.patch(
  "/me/password",
  authRateLimit,
  authenticate,
  validate({ body: changePasswordSchema }),
  updatePassword,
);

// Student only
apiRouter.get(
  "/student/academic-data",
  authenticate,
  requireRole("student"),
  academicData,
);
const student = [authenticate, requireRole("student")];
apiRouter.get(
  "/student/dashboard",
  ...student,
  validate({ query: termQuerySchema }),
  getStudentDashboard,
);
apiRouter.get(
  "/student/my-courses",
  ...student,
  validate({ query: myCoursesQuerySchema }),
  getMyCourses,
);
apiRouter.get("/student/plan", ...student, getMyPlan);
apiRouter.get("/student/custom-plan", ...student, getMyCustomPlan);
apiRouter.get("/student/saved-plan", ...student, getMySavedPlan);
apiRouter.post(
  "/student/add-drop/check",
  ...student,
  validate({ body: addDropSchema }),
  checkMyAddDrop,
);
apiRouter.get("/student/add-drop/requests", ...student, getMyAddDropRequests);
apiRouter.post(
  "/student/add-drop/requests",
  ...student,
  validate({ body: addDropRequestSchema }),
  postAddDropRequest,
);
apiRouter.post("/student/add-drop/requests/:id/cancel", ...student, cancelAddDropRequest);
apiRouter.get(
  "/student/expected-offerings",
  ...student,
  validate({ query: expectedOfferingsQuerySchema }),
  getExpectedOfferings,
);
apiRouter.get(
  "/student/expected-offerings/:courseId",
  ...student,
  validate({ query: termQuerySchema }),
  getExpectedOffering,
);

// Coordinator only
apiRouter.put(
  "/offering-decisions",
  authenticate,
  requireRole("coordinator"),
  validate({ body: decisionSchema }),
  putDecision,
);
apiRouter.get(
  "/offering-decisions",
  authenticate,
  requireRole("coordinator"),
  validate({ query: listQuerySchema }),
  getDecisions,
);
apiRouter.get(
  "/data-gaps",
  authenticate,
  requireRole("coordinator"),
  validate({ query: dataGapsQuerySchema }),
  getCoordinatorDataGaps,
);
const coordinator = [authenticate, requireRole("coordinator")];

// Advisor reads: only the advisor's assigned students (Omar, 2026-11-29).
const advisor = [authenticate, requireRole("advisor")];
apiRouter.get(
  "/advisor/dashboard",
  ...advisor,
  validate({ query: advisorDashboardQuerySchema }),
  getAdvisorDashboard,
);
apiRouter.get(
  "/advisor/students",
  ...advisor,
  validate({ query: advisorStudentsQuerySchema }),
  getAdvisorStudents,
);
apiRouter.get("/advisor/students/:studentId", ...advisor, getAdvisorStudent);
apiRouter.get("/advisor/students/:studentId/plan", ...advisor, getAdvisorStudentPlan);
apiRouter.get("/advisor/students/:studentId/custom-plan", ...advisor, getAdvisorStudentCustomPlan);
apiRouter.get("/advisor/students/:studentId/saved-plan", ...advisor, getAdvisorSavedPlan);
apiRouter.post("/advisor/students/:studentId/saved-plan", ...advisor, postAdvisorSavedPlan);
apiRouter.put(
  "/advisor/students/:studentId/saved-plan",
  ...advisor,
  validate({ body: savedPlanSchema }),
  putAdvisorSavedPlan,
);
apiRouter.delete("/advisor/students/:studentId/saved-plan", ...advisor, deleteAdvisorSavedPlan);
apiRouter.get("/advisor/students/:studentId/expected-graduation", ...advisor, getAdvisorStudentExpectedGraduation);
apiRouter.post(
  "/advisor/students/:studentId/add-drop/check",
  ...advisor,
  validate({ body: addDropSchema }),
  checkAdvisorStudentAddDrop,
);
apiRouter.get(
  "/advisor/add-drop/requests",
  ...advisor,
  validate({ query: addDropRequestsQuerySchema }),
  getAddDropRequests,
);
apiRouter.post(
  "/advisor/add-drop/requests/:id/decision",
  ...advisor,
  validate({ body: addDropDecisionSchema }),
  decideAddDropRequest,
);
// Next-term intent (2026-12-20): the student, or their assigned advisor, says which courses they will take.
apiRouter.get("/advisor/students/:studentId/intents", ...advisor, validate({ query: intentQuerySchema }), getAdvisorIntent);
apiRouter.put("/advisor/students/:studentId/intents", ...advisor, validate({ body: intentBodySchema }), putAdvisorIntent);
apiRouter.get("/student/intents", ...student, validate({ query: intentQuerySchema }), getStudentIntent);
apiRouter.put("/student/intents", ...student, validate({ body: intentBodySchema }), putStudentIntent);
apiRouter.get("/coordinator/intents", ...coordinator, validate({ query: intentCountsQuerySchema }), getIntentCounts);
apiRouter.get(
  "/advisor/students/:studentId/courses",
  ...advisor,
  validate({ query: advisorCoursesQuerySchema }),
  getAdvisorStudentCourses,
);
apiRouter.get(
  "/advisor/offerings",
  ...advisor,
  validate({ query: advisorOfferingsQuerySchema }),
  getAdvisorOfferings,
);
apiRouter.get("/advisor/rules", ...advisor, getAdvisorRules);
apiRouter.get(
  "/advisor/offerings/:courseId",
  ...advisor,
  validate({ query: advisorOfferingQuerySchema }),
  getAdvisorOffering,
);

// Advisor assignment: coordinators and admins (Omar, 2026-11-29).
const assigners = [authenticate, requireRole("coordinator", "admin")];
apiRouter.get("/advisor-assignments/advisors", ...assigners, getAdvisors);
apiRouter.get(
  "/advisor-assignments/students",
  ...assigners,
  validate({ query: assignmentStudentsQuerySchema }),
  getAssignmentStudents,
);
apiRouter.put(
  "/advisor-assignments",
  ...assigners,
  validate({ body: assignSchema }),
  putAssignments,
);
apiRouter.post(
  "/advisor-assignments/unassign",
  ...assigners,
  validate({ body: unassignSchema }),
  postUnassign,
);
apiRouter.get("/coordinator/terms", ...coordinator, getCoordinatorTerms);
apiRouter.put(
  "/coordinator/planning-term",
  ...coordinator,
  validate({ body: planningTermSchema }),
  putPlanningTerm,
);
apiRouter.get("/courses/:courseId/rules", ...coordinator, getCourseRules);
apiRouter.get(
  "/coordinator/bylaw-reference",
  ...coordinator,
  getBylawReference,
);
apiRouter.get(
  "/coordinator/study-plan-baseline",
  ...coordinator,
  getStudyPlanBaseline,
);
apiRouter.get(
  "/coordinator/study-plan-baseline/:templateId",
  ...coordinator,
  getStudyPlanBaselineTemplate,
);
apiRouter.get(
  "/coordinator/decision-history",
  ...coordinator,
  validate({ query: decisionHistoryQuerySchema }),
  getDecisionHistory,
);
apiRouter.post(
  "/forecast-runs",
  authenticate,
  requireRole("coordinator"),
  validate({ body: createForecastRunSchema }),
  postForecastRun,
);
apiRouter.get(
  "/forecast-runs",
  authenticate,
  requireRole("coordinator"),
  validate({ query: forecastRunsQuerySchema }),
  getForecastRuns,
);
apiRouter.get(
  "/forecast-runs/export",
  authenticate,
  requireRole("coordinator"),
  validate({ query: forecastExportQuerySchema }),
  getForecastExport,
);
apiRouter.get(
  "/forecast-runs/offerable-courses",
  authenticate,
  requireRole("coordinator"),
  getOfferableCourses,
);
apiRouter.get(
  "/forecast-runs/:runId/courses",
  authenticate,
  requireRole("coordinator"),
  validate({ query: forecastCoursesQuerySchema }),
  getForecastRunCourses,
);
apiRouter.get(
  "/forecast-runs/:runId/pools",
  authenticate,
  requireRole("coordinator"),
  getForecastRunPools,
);
apiRouter.get(
  "/forecast-runs/:runId/accuracy",
  authenticate,
  requireRole("coordinator"),
  getForecastRunAccuracy,
);
apiRouter.get(
  "/forecast-runs/:runId/zero-forecast-warnings",
  authenticate,
  requireRole("coordinator"),
  getForecastRunZeroWarnings,
);
apiRouter.get(
  "/forecast-runs/:runId/courses/:courseId",
  authenticate,
  requireRole("coordinator"),
  getForecastRunCourseDetail,
);

// Admin only
const admin = [authenticate, requireRole("admin")];
// Credit-limit rules are shared with coordinators, who may also write them (Omar, 2026-12-07).
const ruleEditors = [authenticate, requireRole("coordinator", "admin")];
// The study-plan reads are shared: coordinators see the same sheets as admins (doctor, 2026-12-07).
// Edits stay admin only.
const planReaders = [authenticate, requireRole("coordinator", "admin")];
apiRouter.get("/admin/users/summary", ...admin, getUsersSummary);
apiRouter.get(
  "/admin/users",
  ...admin,
  validate({ query: usersQuerySchema }),
  getUsers,
);
apiRouter.post(
  "/admin/users",
  ...admin,
  validate({ body: createUserSchema }),
  postUser,
);
apiRouter.patch(
  "/admin/users/:id",
  ...admin,
  validate({ body: updateUserSchema }),
  patchUser,
);
apiRouter.patch(
  "/admin/students/:id/status",
  ...admin,
  validate({ body: studentStatusSchema }),
  patchStudentStatus,
);
apiRouter.get("/rules/credit-limits/template", ...assigners, getRulesTemplate);
apiRouter.post(
  "/rules/credit-limits/import",
  ...assigners,
  validate({ body: rulesImportSchema }),
  postRulesImport,
);
apiRouter.get("/admin/credit-limits/summary", ...ruleEditors, getCreditLimitsSummary);
apiRouter.get(
  "/admin/credit-limits",
  ...ruleEditors,
  validate({ query: creditLimitsQuerySchema }),
  getCreditLimits,
);
apiRouter.post(
  "/admin/credit-limits/reorder",
  ...ruleEditors,
  validate({ body: reorderCreditLimitsSchema }),
  postCreditLimitOrder,
);
apiRouter.post(
  "/admin/credit-limits",
  ...ruleEditors,
  validate({ body: createCreditLimitSchema }),
  postCreditLimit,
);
apiRouter.patch(
  "/admin/credit-limits/:id",
  ...ruleEditors,
  validate({ body: updateCreditLimitSchema }),
  patchCreditLimit,
);
apiRouter.delete("/admin/credit-limits/:id", ...ruleEditors, deleteCreditLimit);
apiRouter.get("/admin/data-gaps/summary", ...admin, getDataGapsSummary);
apiRouter.get(
  "/admin/data-gaps",
  ...admin,
  validate({ query: dataGapsQuerySchema }),
  getDataGaps,
);
apiRouter.get("/admin/data-gaps/:id", ...admin, getDataGapById);
apiRouter.post(
  "/admin/data-gaps",
  ...admin,
  validate({ body: createDataGapSchema }),
  postDataGap,
);
apiRouter.patch(
  "/admin/data-gaps/:id",
  ...admin,
  validate({ body: updateDataGapSchema }),
  patchDataGap,
);
apiRouter.get("/admin/bylaws/summary", ...admin, getBylawsSummary);
apiRouter.get(
  "/admin/bylaws",
  ...admin,
  validate({ query: bylawsQuerySchema }),
  getBylaws,
);
apiRouter.get("/admin/bylaws/:id", ...admin, getBylawById);
apiRouter.post(
  "/admin/bylaws",
  ...admin,
  validate({ body: createBylawSchema }),
  postBylaw,
);
apiRouter.patch(
  "/admin/bylaws/:id",
  ...admin,
  validate({ body: updateBylawSchema }),
  patchBylaw,
);
apiRouter.delete("/admin/bylaws/:id", ...admin, removeBylaw);
apiRouter.get("/admin/terms/summary", ...admin, getTermsSummary);
apiRouter.get(
  "/admin/terms",
  ...admin,
  validate({ query: termsQuerySchema }),
  getTerms,
);
apiRouter.get("/admin/terms/:id", ...admin, getTermById);
apiRouter.post(
  "/admin/terms",
  ...admin,
  validate({ body: createTermSchema }),
  postTerm,
);
apiRouter.patch(
  "/admin/terms/:id",
  ...admin,
  validate({ body: updateTermSchema }),
  patchTerm,
);
apiRouter.get("/admin/courses/summary", ...admin, getCoursesSummary);
apiRouter.get(
  "/admin/courses/requisites",
  ...admin,
  validate({ query: requisitesQuerySchema }),
  getRequisites,
);
apiRouter.get(
  "/admin/courses",
  ...admin,
  validate({ query: coursesQuerySchema }),
  getCourses,
);
apiRouter.get("/admin/courses/:id", ...admin, getCourseById);
apiRouter.post(
  "/admin/courses",
  ...admin,
  validate({ body: createCourseSchema }),
  postCourse,
);
apiRouter.patch(
  "/admin/courses/:id",
  ...admin,
  validate({ body: updateCourseSchema }),
  patchCourse,
);
apiRouter.post(
  "/admin/courses/:id/requisites",
  ...admin,
  validate({ body: requisiteSchema }),
  postRequisite,
);
apiRouter.delete(
  "/admin/courses/:id/requisites/:requisiteId",
  ...admin,
  deleteRequisite,
);
apiRouter.get("/admin/grade-scales/summary", ...admin, getGradeScalesSummary);
apiRouter.get(
  "/admin/grade-scales",
  ...admin,
  validate({ query: gradeScalesQuerySchema }),
  getGradeScales,
);
apiRouter.get("/admin/grade-scales/:id", ...admin, getGradeScaleById);
apiRouter.patch(
  "/admin/grade-scales/:id",
  ...admin,
  validate({ body: updateGradeScaleSchema }),
  patchGradeScale,
);
apiRouter.put(
  "/admin/grade-scales/:id/entries",
  ...admin,
  validate({ body: replaceEntriesSchema }),
  putGradeEntries,
);
apiRouter.get("/admin/class-sizes", ...admin, getClassSizes);
apiRouter.put(
  "/admin/class-sizes/defaults/:component",
  ...admin,
  validate({ body: defaultBodySchema }),
  putDefault,
);
apiRouter.put(
  "/admin/class-sizes/courses/:courseId/:component",
  ...admin,
  validate({ body: overrideBodySchema }),
  putOverride,
);
apiRouter.delete(
  "/admin/class-sizes/courses/:courseId/:component",
  ...admin,
  deleteOverride,
);
apiRouter.get("/admin/programs/summary", ...admin, getProgramsSummary);
apiRouter.get(
  "/admin/programs",
  ...admin,
  validate({ query: programsQuerySchema }),
  getPrograms,
);
apiRouter.get("/admin/programs/:id", ...admin, getProgramById);
apiRouter.post(
  "/admin/programs",
  ...admin,
  validate({ body: createProgramSchema }),
  postProgram,
);
apiRouter.patch(
  "/admin/programs/:id",
  ...admin,
  validate({ body: updateProgramSchema }),
  patchProgram,
);
apiRouter.post(
  "/admin/programs/:id/tracks",
  ...admin,
  validate({ body: createTrackSchema }),
  postTrack,
);
apiRouter.get(
  "/admin/tracks",
  ...admin,
  validate({ query: tracksQuerySchema }),
  getTracks,
);
apiRouter.patch(
  "/admin/tracks/:id",
  ...admin,
  validate({ body: updateTrackSchema }),
  patchTrack,
);
apiRouter.get(
  "/admin/study-plans/summary",
  ...planReaders,
  getStudyPlansSummary,
);
apiRouter.get(
  "/admin/study-plans",
  ...planReaders,
  validate({ query: studyPlansQuerySchema }),
  getStudyPlans,
);
apiRouter.get("/admin/study-plans/:id", ...planReaders, getStudyPlanById);
apiRouter.post(
  "/admin/study-plans/:id/slots",
  ...admin,
  validate({ body: createSlotSchema }),
  postSlot,
);
apiRouter.patch(
  "/admin/study-plans/:id/slots/:slotId",
  ...admin,
  validate({ body: updateSlotSchema }),
  patchSlot,
);
apiRouter.delete("/admin/study-plans/:id/slots/:slotId", ...admin, deleteSlot);
apiRouter.get(
  "/admin/elective-pools",
  ...planReaders,
  validate({ query: poolsQuerySchema }),
  getElectivePools,
);
apiRouter.get(
  "/admin/audit/summary",
  ...admin,
  validate({ query: auditSummarySchema }),
  getAuditSummary,
);
apiRouter.get(
  "/admin/audit/export",
  ...admin,
  validate({ query: auditExportSchema }),
  getAuditExport,
);
apiRouter.get(
  "/admin/audit",
  ...admin,
  validate({ query: auditQuerySchema }),
  getAuditEvents,
);
apiRouter.get("/admin/audit/:id", ...admin, getAuditEvent);

// University data and imports: read from what npm run db:import recorded; faculty has no data.
apiRouter.get(
  "/admin/university-data/summary",
  ...admin,
  getUniversityDataSummary,
);
apiRouter.get(
  "/admin/university-data/registrations",
  ...admin,
  validate({ query: registrationsQuerySchema }),
  getRegistrations,
);
apiRouter.get(
  "/admin/university-data/registrations/:id",
  ...admin,
  getRegistrationById,
);
apiRouter.get(
  "/admin/university-data/snapshots",
  ...admin,
  validate({ query: snapshotsQuerySchema }),
  getSnapshots,
);
apiRouter.get(
  "/admin/university-data/faculty",
  ...admin,
  validate({ query: anyListQuerySchema }),
  getEmptyList,
);
apiRouter.get(
  "/admin/imports",
  ...admin,
  validate({ query: importsQuerySchema }),
  getImports,
);
apiRouter.get("/admin/university-data/faculty/:id", ...admin, getNothing);
apiRouter.get("/admin/imports/summary", ...admin, getImportsSummary);
apiRouter.get("/admin/imports/:id", ...admin, getImportById);
apiRouter.get(
  "/admin/imports/:id/issues",
  ...admin,
  validate({ query: importIssuesQuerySchema }),
  getImportIssues,
);
apiRouter.patch(
  "/admin/imports/:id/issues/:issueId",
  ...admin,
  validate({ body: reviewIssueSchema }),
  patchImportIssue,
);
apiRouter.post("/admin/university-data/snapshots", ...admin, postNotAvailable);
apiRouter.post("/admin/imports", ...admin, postNotAvailable);
apiRouter.get("/admin/dashboard", ...admin, getDashboard);
