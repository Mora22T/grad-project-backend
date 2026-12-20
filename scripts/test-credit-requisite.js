import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import pg from "pg";
import { auditReferenceData } from "./reference-data-audit.js";

// Requires an explicitly configured disposable database. Never load .env.
const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) {
  throw new Error(
    "Set TEST_DATABASE_URL to a migrated, seeded database ending in _test",
  );
}
const client = new pg.Client({ connectionString: url });
const sql = await readFile(
  new URL("../db/queries/course_requisites_grouped.sql", import.meta.url),
  "utf8",
);
let bylawId;
let courseId;
let ruleId;
before(async () => {
  await client.connect();
  assert.match(
    (await client.query("SELECT current_database() AS name")).rows[0].name,
    /_test$/,
  );
  const { rows } =
    await client.query(`SELECT b.id AS bylaw, c.id AS course, r.id AS rule
    FROM bylaw b JOIN course c ON c.bylaw_id=b.id JOIN requisite r ON r.course_id=c.id
    WHERE b.code='bylaw_2025' AND c.code='CSC 493' AND r.requisite_type='credits'`);
  assert.equal(rows.length, 1);
  ({ bylaw: bylawId, course: courseId, rule: ruleId } = rows[0]);
});
after(async () => {
  await client.end();
});

test("actual prerequisite query returns one independent inclusive 87-credit rule", async () => {
  const rules = (await client.query(sql, [bylawId])).rows.filter(
    (r) => r.course_id === courseId,
  );
  assert.equal(rules.length, 1);
  assert.equal(rules[0].requisite_type, "credits");
  assert.equal(rules[0].group_number, 1);
  assert.equal(rules[0].min_credits_passed, 87);
  for (const key of [
    "required_course_id",
    "standing_band_id",
    "standing_level",
    "max_credits_passed",
    "placement_id",
    "placement_code",
  ])
    assert.equal(rules[0][key], null);
  // Contract boundary examples; the external eligibility engine is not in this repo.
  for (const [completed, meetsMinimum] of [
    [86, false],
    [87, true],
    [88, true],
  ]) {
    assert.equal(completed >= rules[0].min_credits_passed, meetsMinimum);
  }
});

test("standing-band query fields retain their original meaning", async () => {
  const rules = (await client.query(sql, [bylawId])).rows;
  const junior = rules.filter(
    (r) => r.requisite_type === "standing" && r.standing_level === "junior",
  );
  assert.equal(junior.length, 2);
  assert.ok(
    junior.every(
      (r) => r.min_credits_passed === 62 && r.max_credits_passed === 96,
    ),
  );
  const oldBylaw = (
    await client.query("SELECT id FROM bylaw WHERE code='old_cs'")
  ).rows[0].id;
  const oldRules = (await client.query(sql, [oldBylaw])).rows;
  // The old bylaw has no standing requisite: CSCI 490's "Senior Standing" became 67 credits.
  assert.ok(oldRules.every((r) => r.requisite_type !== "standing"));
});

// Team decisions of 2026-11-27 (seeds 001, 008, 009, 017). Data-contract checks: the
// eligibility and cap engines are not in this repo, so comparisons show what the rows mean.
async function oldBylawId() {
  return (await client.query("SELECT id FROM bylaw WHERE code='old_cs'"))
    .rows[0].id;
}

// CSCI 495 and CSCI 496: 99 passed credits (team decision, Omar, 2026-11-28; BRIEF.md §6 said 100).
test("old credit minimums: CSCI 490 and COMM 401 67, CSCI 495 and CSCI 496 99", async () => {
  const oldBylaw = await oldBylawId();
  const codes = new Map(
    (
      await client.query("SELECT id, code FROM course WHERE bylaw_id=$1", [
        oldBylaw,
      ])
    ).rows.map((r) => [r.id, r.code]),
  );
  const rules = (await client.query(sql, [oldBylaw])).rows;
  const credits = rules.filter((r) => r.requisite_type === "credits");
  assert.deepEqual(
    credits
      .map((r) => [
        codes.get(r.course_id),
        r.group_number,
        r.min_credits_passed,
      ])
      .sort(),
    [
      ["COMM 401", 1, 67],
      ["CSCI 490", 1, 67],
      ["CSCI 495", 1, 99],
      ["CSCI 496", 1, 99],
    ],
  );
  for (const rule of credits) {
    for (const key of [
      "required_course_id",
      "standing_band_id",
      "standing_level",
      "max_credits_passed",
      "placement_id",
      "placement_code",
    ])
      assert.equal(rule[key], null);
  }
  for (const [minimum, completed, meets] of [
    [67, 66, false],
    [67, 67, true],
    [99, 98, false],
    [99, 99, true],
  ]) {
    assert.equal(completed >= minimum, meets);
  }
  // CSCI 496: the credit minimum and CSCI 495 in the same group, so both apply (AND).
  const project2 = rules
    .filter((r) => codes.get(r.course_id) === "CSCI 496")
    .map((r) => [
      r.group_number,
      r.requisite_type,
      codes.get(r.required_course_id) ?? null,
    ])
    .sort();
  assert.deepEqual(project2, [
    [1, "course", "CSCI 495"],
    [1, "credits", null],
  ]);
  // CSCI 467: CSCI 322 and CSCI 305 in one group (track images; team decision, Omar,
  // 2026-11-28, replacing CSCI 322 alone from 2026-11-27).
  assert.deepEqual(
    rules
      .filter((r) => codes.get(r.course_id) === "CSCI 467")
      .map((r) => [
        r.group_number,
        r.requisite_type,
        codes.get(r.required_course_id),
      ])
      .sort(),
    [
      [1, "course", "CSCI 305"],
      [1, "course", "CSCI 322"],
    ],
  );
});

// Team decision (Omar, 2026-11-28): the track images win where they show the course; every other
// table reading stays as seeded. Same group = AND.
test("old prerequisites of the 2026-11-28 decision (track images)", async () => {
  const { rows } = await client.query(
    `SELECT c.code, r.group_number, r.requisite_type, rc.code AS required
       FROM requisite r
       JOIN course c ON c.id = r.course_id
       LEFT JOIN course rc ON rc.id = r.required_course_id
      WHERE c.bylaw_id = $1
        AND c.code IN ('CSCI 221', 'CSCI 305', 'CSCI 313', 'CSCI 415',
                       'CSCI 467', 'CSCI 471', 'CSCI 475', 'CSCI 479')
      ORDER BY c.code, rc.code`,
    [await oldBylawId()],
  );
  assert.deepEqual(
    rows.map((r) => [r.code, r.group_number, r.requisite_type, r.required]),
    [
      ["CSCI 221", 1, "course", "PHYS 101C"],
      ["CSCI 305", 1, "course", "CSCI 217"],
      ["CSCI 313", 1, "course", "CSCI 217"],
      ["CSCI 415", 1, "course", "CSCI 311"],
      ["CSCI 415", 1, "course", "CSCI 419"],
      ["CSCI 467", 1, "course", "CSCI 305"],
      ["CSCI 467", 1, "course", "CSCI 322"],
      ["CSCI 471", 1, "course", "CSCI 208"],
      ["CSCI 475", 1, "course", "CSCI 315"],
      ["CSCI 479", 1, "course", "CSCI 102"],
    ],
  );
  const { rows: totals } = await client.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE r.requisite_type = 'course')::int AS course,
            count(*) FILTER (WHERE r.requisite_type = 'credits')::int AS credits
       FROM requisite r JOIN course c ON c.id = r.course_id WHERE c.bylaw_id = $1`,
    [await oldBylawId()],
  );
  assert.deepEqual(totals, [{ total: 51, course: 47, credits: 4 }]);
});

// Team decision (Omar, 2026-11-28): a same-course pair is one course, stored under the sheet code;
// the table-code rows are deleted (team decision (Omar, 2026-12-05)).
test("same-course pairs: table codes are not old_cs courses and requisites name the sheet code", async () => {
  const oldBylaw = await oldBylawId();
  const tableCodes = [
    "CSCI 201",
    "CSCI 304",
    "CSCI 404",
    "PHYS 101",
    "ECEN 101",
  ];
  const { rows: gone } = await client.query(
    `SELECT code FROM course WHERE bylaw_id = $1 AND code = ANY($2)`,
    [oldBylaw, tableCodes],
  );
  assert.deepEqual(gone, []);
  // bylaw_2025 keeps its own PHYS 101
  const { rows: phys2025 } = await client.query(
    `SELECT code FROM course WHERE bylaw_id = $1 AND code = 'PHYS 101'`,
    [bylawId],
  );
  assert.equal(phys2025.length, 1);
  const { rows: targets } = await client.query(
    `SELECT rc.code, count(*)::int AS n
       FROM requisite r
       JOIN course c ON c.id = r.course_id
       JOIN course rc ON rc.id = r.required_course_id
      WHERE c.bylaw_id = $1
        AND rc.code IN ('CSCI 102', 'CSCI 208', 'CSCI 305', 'PHYS 101C', 'ECEN 101C')
      GROUP BY rc.code ORDER BY rc.code`,
    [oldBylaw],
  );
  assert.deepEqual(
    targets.map((r) => [r.code, r.n]),
    [
      ["CSCI 102", 3],
      ["CSCI 208", 7],
      ["CSCI 305", 1],
      ["ECEN 101C", 1],
      ["PHYS 101C", 2],
    ],
  );
  const { rows: equivalence } = await client.query(
    `SELECT count(*)::int AS n FROM course_equivalence`,
  );
  assert.deepEqual(equivalence, [{ n: 0 }]);
});

test("all 28 old_prereq_conflict gaps are resolved; the co-requisite gap stays open", async () => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'resolved')::int AS resolved
       FROM data_gap WHERE left(category, 20) = 'old_prereq_conflict_'`,
  );
  assert.deepEqual(rows, [{ total: 28, resolved: 28 }]);
  const { rows: open } = await client.query(
    `SELECT category, status FROM data_gap WHERE category = ANY($1) ORDER BY category`,
    [
      [
        "old_or_concurrent",
        "old_plan_prereq_order_csci_313",
        "old_school_certificate_placement",
        "old_sheet_vs_table_codes",
      ],
    ],
  );
  assert.deepEqual(open, [
    { category: "old_or_concurrent", status: "open" },
    { category: "old_plan_prereq_order_csci_313", status: "open" },
    // school certificate: decided, no change needed (team decision, Omar, 2026-11-28)
    { category: "old_school_certificate_placement", status: "resolved" },
    // one course under the sheet code (team decision, Omar, 2026-11-28)
    { category: "old_sheet_vs_table_codes", status: "resolved" },
  ]);
  // The open gap records that the 4 Intensive sheets place CSCI 313 (Year 3 Fall) a term before
  // its prerequisite CSCI 217 (Year 3 Spring); the plan slots are not moved.
  const { rows: order } = await client.query(
    `SELECT pt.source_sheet, c.code, ps.study_year, ps.term_type
       FROM plan_slot ps
       JOIN plan_template pt ON pt.id = ps.plan_template_id
       JOIN course c ON c.id = ps.course_id
      WHERE pt.bylaw_id = $1 AND c.code IN ('CSCI 217', 'CSCI 313')
        AND pt.english_path = 'intensive'
      ORDER BY pt.source_sheet, c.code`,
    [await oldBylawId()],
  );
  assert.equal(order.length, 12);
  for (const r of order) {
    assert.deepEqual(
      [r.study_year, r.term_type],
      r.code === "CSCI 313" ? [3, "fall"] : [3, "spring"],
      `${r.source_sheet} ${r.code}`,
    );
  }
});

test("old standing bands: 0-35, 36-70, 71-105, 106+ (maximum exclusive)", async () => {
  const bands = (
    await client.query(
      `SELECT level, min_credits_passed AS min, max_credits_passed AS max
         FROM standing_band WHERE bylaw_id=$1 ORDER BY min_credits_passed`,
      [await oldBylawId()],
    )
  ).rows;
  assert.deepEqual(bands, [
    { level: "freshman", min: 0, max: 36 },
    { level: "sophomore", min: 36, max: 71 },
    { level: "junior", min: 71, max: 106 },
    { level: "senior", min: 106, max: null },
  ]);
  const levelFor = (passed) =>
    bands.find((b) => passed >= b.min && (b.max === null || passed < b.max))
      .level;
  for (const [passed, level] of [
    [0, "freshman"],
    [35, "freshman"],
    [36, "sophomore"],
    [70, "sophomore"],
    [71, "junior"],
    [105, "junior"],
    [106, "senior"],
    [135, "senior"],
  ]) {
    assert.equal(levelFor(passed), level, `${passed} passed credits`);
  }
});

test("credit limits: old fall/spring graduating first, summer graduating 7 (Art. 16, no exception) before default 7; 2025 CGPA 3.00-3.30 is 21", async () => {
  const limitsSql = await readFile(
    new URL("../db/queries/credit_limits_for_bylaw.sql", import.meta.url),
    "utf8",
  );
  const old = (await client.query(limitsSql, [await oldBylawId()])).rows;
  const oldSummer = old
    .filter((r) => r.term_type === "summer")
    .map((r) => [r.priority, r.population, r.max_credits]);
  assert.deepEqual(oldSummer, [
    [5, "graduating", 7],
    [6, "default", 7],
  ]);
  // The graduating allowance applies in fall and spring too and comes before the CGPA-below-2.00
  // cap (team decision, Omar, 2026-11-28; priority 1: Omar, 2026-12-05): no maximum is stored, the
  // forecast uses the credits the student still needs. The other rows moved down by one.
  assert.deepEqual(
    old
      .filter((r) => r.term_type === "fall_spring")
      .map((r) => [r.priority, r.population, r.max_cgpa, r.max_credits]),
    [
      [1, "graduating", null, null],
      [2, "default", "2.00", 13],
      [3, "past_first_year", null, 21],
      [4, "default", null, 19],
    ],
  );
  const { rows: oldGraduating } = await client.query(
    `SELECT min_credits, min_cgpa, source_reference FROM credit_limit
      WHERE bylaw_id = $1 AND term_type = 'fall_spring' AND population = 'graduating'`,
    [await oldBylawId()],
  );
  assert.equal(oldGraduating.length, 1);
  assert.equal(oldGraduating[0].min_credits, null);
  assert.equal(oldGraduating[0].min_cgpa, null);
  assert.ok(
    oldGraduating[0].source_reference.startsWith(
      "team decision (Omar, 2026-11-28",
    ),
  );
  const rows2025 = (await client.query(limitsSql, [bylawId])).rows;
  const band = rows2025.find((r) => r.priority === 6);
  assert.deepEqual(
    [
      band.term_type,
      band.population,
      band.min_cgpa,
      band.min_cgpa_inclusive,
      band.max_cgpa,
      band.max_cgpa_inclusive,
      band.max_credits,
    ],
    ["fall_spring", "default", "3.00", true, "3.30", false, 21],
  );
  // "After the first semester": the first-semester row (18) is matched before the band.
  const firstSemester = rows2025.find((r) => r.population === "first_semester");
  assert.equal(firstSemester.max_credits, 18);
  assert.ok(firstSemester.priority < band.priority);
  // The graduating allowance (21) wins over the CGPA-below-2.00 cap (12): team decision
  // (BRIEF.md §6, 2026-11-27; Omar, 2026-11-28). The two rows swapped priorities 2 and 4.
  assert.deepEqual(
    rows2025
      .filter((r) => r.term_type === "fall_spring")
      .map((r) => [r.priority, r.population, r.max_cgpa, r.max_credits]),
    [
      [1, "first_semester", null, 18],
      [2, "graduating", null, 21],
      [3, "default", null, 21],
      [4, "default", "2.00", 12],
      [5, "default", "3.00", 18],
      [6, "default", "3.30", 21],
      [7, "default", null, null],
      [8, "credits_remaining_below_minimum", null, null],
    ],
  );
  const graduating = rows2025.find(
    (r) => r.term_type === "fall_spring" && r.population === "graduating",
  );
  const lowGpa = rows2025.find(
    (r) => r.term_type === "fall_spring" && r.max_cgpa === "2.00",
  );
  assert.ok(graduating.priority < lowGpa.priority);
});

// Team decision (Omar, 2026-11-28): the workbook codes are official, so the 7 sheet-only old
// courses count toward the degree and the registration cap (counts_in_gpa since 2026-11-27).
test("the 7 sheet-only old courses are true / true / true", async () => {
  const { rows } = await client.query(
    `SELECT c.code, c.counts_in_gpa, c.counts_toward_degree, c.counts_toward_registration_cap
       FROM course c WHERE c.bylaw_id=$1 AND c.code = ANY($2) ORDER BY c.code`,
    [
      await oldBylawId(),
      [
        "CSCI 102",
        "CSCI 112",
        "CSCI 208",
        "CSCI 305",
        "ECEN 101C",
        "PHYS 101C",
        "SSCI 301",
      ],
    ],
  );
  assert.equal(rows.length, 7);
  for (const row of rows) {
    assert.equal(row.counts_in_gpa, true, row.code);
    assert.equal(row.counts_toward_degree, true, row.code);
    assert.equal(row.counts_toward_registration_cap, true, row.code);
  }
});

// Team decision (BRIEF.md §6, 2026-11-27; provisional until the doctor confirms, Omar
// 2026-11-28): internship and training count toward the term maximum in both bylaws.
test("training, internship and senior project courses consume the registration cap", async () => {
  const { rows } = await client.query(
    `SELECT b.code AS bylaw, c.code, c.counts_toward_registration_cap AS cap
       FROM course c JOIN bylaw b ON b.id = c.bylaw_id
      WHERE (b.code = 'old_cs' AND c.code IN ('CSCI 490', 'COMM 401'))
         OR (b.code = 'bylaw_2025' AND c.code IN ('CSC 291', 'CSC 391', 'CSC 493', 'CSC 494'))
      ORDER BY b.code, c.code`,
  );
  assert.deepEqual(
    rows.map((r) => [r.bylaw, r.code, r.cap]),
    [
      ["bylaw_2025", "CSC 291", true],
      ["bylaw_2025", "CSC 391", true],
      ["bylaw_2025", "CSC 493", true],
      ["bylaw_2025", "CSC 494", true],
      ["old_cs", "COMM 401", true],
      ["old_cs", "CSCI 490", true],
    ],
  );
});

test("no seeded course has a null flag in either bylaw", async () => {
  const { rows } = await client.query(
    `SELECT b.code AS bylaw, c.code FROM course c JOIN bylaw b ON b.id = c.bylaw_id
      WHERE b.code IN ('old_cs', 'bylaw_2025')
        AND (c.counts_toward_degree IS NULL OR c.counts_in_gpa IS NULL
             OR c.counts_toward_registration_cap IS NULL)`,
  );
  assert.deepEqual(rows, []);
});

// Team decision (BRIEF.md §6, 2026-11-27): CSCI 459 and CSCI 469 are in the elective lists.
test("the Media and Big Data pools hold CSCI 459 and CSCI 469", async () => {
  const { rows } = await client.query(
    `SELECT ep.name, string_agg(c.code, ',' ORDER BY c.code) AS codes
       FROM elective_pool ep
       JOIN elective_pool_course epc ON epc.elective_pool_id = ep.id
       JOIN course c ON c.id = epc.course_id
      WHERE ep.bylaw_id = $1
      GROUP BY ep.name ORDER BY ep.name`,
    [await oldBylawId()],
  );
  const codes = Object.fromEntries(rows.map((r) => [r.name, r.codes]));
  assert.equal(
    codes["Media track technical elective"],
    "CSCI 455,CSCI 456,CSCI 457,CSCI 458,CSCI 459",
  );
  assert.equal(
    codes["Big Data track technical elective"],
    "CSCI 462,CSCI 464,CSCI 465,CSCI 469",
  );
  assert.ok(!codes["General track elective"].includes("CSCI 459"));
  assert.ok(!codes["General track elective"].includes("CSCI 469"));
});

test("the 9 data gaps answered by the pools and cap flags decisions are resolved", async () => {
  const { rows } = await client.query(
    `SELECT category, status FROM data_gap WHERE category = ANY($1) ORDER BY category`,
    [
      [
        "big_data_elective_csci_469",
        "media_elective_csci_459",
        "old_math_302_unknown",
        "old_prereq_conflict_csci_207",
        "old_sheet_only_codes",
        "old_sheet_only_csci_112",
        "old_track_elective_count",
        "project_management_code",
        "training_registration_cap",
      ],
    ],
  );
  assert.equal(rows.length, 9);
  assert.ok(rows.every((r) => r.status === "resolved"));
  // Not part of this decision: the sheet/table code pairs, resolved later (one course under the
  // sheet code, team decision, Omar, 2026-11-28).
  const { rows: pairs } = await client.query(
    `SELECT status FROM data_gap WHERE category = 'old_sheet_vs_table_codes'`,
  );
  assert.deepEqual(pairs, [{ status: "resolved" }]);
});

test("the 6 data gaps answered by the team decisions are resolved", async () => {
  const { rows } = await client.query(
    `SELECT category, status FROM data_gap WHERE category = ANY($1) ORDER BY category`,
    [
      [
        "credit_cap_cgpa_3_0_to_3_3",
        "old_core_course_count",
        "old_prereq_conflict_csci_467",
        "old_prereq_conflict_csci_490",
        "old_senior_standing_course",
        "old_senior_threshold",
      ],
    ],
  );
  assert.equal(rows.length, 6);
  assert.ok(rows.every((r) => r.status === "resolved"));
  // Both decided on 2026-11-28 and resolved: the old "first year" with no change needed (team
  // decision, Omar), and the CSCI 221 conflict by the prerequisite decision (a plain PHYS 101
  // prerequisite).
  const { rows: later } = await client.query(
    `SELECT category, status FROM data_gap
      WHERE category IN ('old_first_year', 'old_prereq_conflict_csci_221') ORDER BY category`,
  );
  assert.deepEqual(later, [
    { category: "old_first_year", status: "resolved" },
    { category: "old_prereq_conflict_csci_221", status: "resolved" },
  ]);
});

// MATH 001 is one course with the workbook's MATH 100, stored as MATH 100 (team decision, Omar,
// 2026-11-29); the table code is not an old_cs course (team decision, Omar, 2026-12-05). MATH 100
// has 0 credits (the course description's "(O CH)"; team decision, Omar, 2026-11-28), the
// zero-credit flags, lecture 2 and tutorial 2 (team decision, Omar, 2026-11-29), no requisite and
// its 6 plan slots.
test("MATH 001 is stored as MATH 100: 0 credits, the zero-credit flags, 2 components, no requisite", async () => {
  const oldBylaw = await oldBylawId();
  const { rows } = await client.query(
    `SELECT c.code, c.credits, c.counts_toward_degree, c.counts_in_gpa, c.counts_toward_registration_cap,
            (SELECT count(*)::int FROM requisite r WHERE r.course_id = c.id) AS requisites,
            (SELECT count(*)::int FROM plan_slot ps WHERE ps.course_id = c.id) AS slots,
            (SELECT count(*)::int FROM elective_pool_course pc WHERE pc.course_id = c.id) AS pools,
            (SELECT count(*)::int FROM course_component cc WHERE cc.course_id = c.id) AS components
       FROM course c WHERE c.bylaw_id = $1 AND c.code IN ('MATH 001', 'MATH 100') ORDER BY c.code`,
    [oldBylaw],
  );
  assert.deepEqual(
    rows.map((r) => [
      r.code,
      r.credits,
      r.counts_toward_degree,
      r.counts_in_gpa,
      r.counts_toward_registration_cap,
      r.requisites,
      r.pools,
      r.components,
      r.slots,
    ]),
    [["MATH 100", 0, false, false, true, 0, 0, 2, 6]],
  );
  const { rows: pairs } = await client.query(
    `SELECT count(*)::int AS n FROM course_equivalence ce
       JOIN course a ON a.id = ce.old_course_id JOIN course b ON b.id = ce.new_course_id
      WHERE 'MATH 001' IN (a.code, b.code)`,
  );
  assert.equal(pairs[0].n, 0);
});

// Team decisions of 2026-11-28 and 2026-11-29 on credits and rules.
test("the 3 data gaps answered by the credits and rules decisions are resolved", async () => {
  const { rows } = await client.query(
    `SELECT category, status FROM data_gap WHERE category = ANY($1) ORDER BY category`,
    [
      [
        "credit_cap_low_gpa_vs_graduating",
        "old_csci_221l_lab",
        "old_math_001_credits",
        "old_general_track_big_data_copy",
        "old_or_concurrent",
        "old_prereq_conflict_csci_221",
        "old_school_certificate_placement",
        "old_weekly_hours",
      ],
    ],
  );
  assert.deepEqual(rows, [
    { category: "credit_cap_low_gpa_vs_graduating", status: "resolved" },
    { category: "old_csci_221l_lab", status: "resolved" },
    { category: "old_general_track_big_data_copy", status: "open" },
    { category: "old_math_001_credits", status: "resolved" },
    { category: "old_or_concurrent", status: "open" },
    // resolved by the prerequisite decision (Omar, 2026-11-28)
    { category: "old_prereq_conflict_csci_221", status: "resolved" },
    // school certificate / ENGL placement: decided, no change needed (team decision, Omar, 2026-11-28)
    { category: "old_school_certificate_placement", status: "resolved" },
    { category: "old_weekly_hours", status: "open" },
  ]);
  // CSCI 221 stays one 4-credit course (team decision, Omar, 2026-11-29).
  const { rows: logic } = await client.query(
    `SELECT credits FROM course WHERE bylaw_id = $1 AND code = 'CSCI 221'`,
    [await oldBylawId()],
  );
  assert.deepEqual(logic, [{ credits: 4 }]);
});

// The 4 general templates (team decision, Omar, 2026-11-28): the Big Data sheet of each pair with
// CSCI 461 (Year 3 Spring), CSCI 467 and the technical elective (Year 4 Spring #1, #4) replaced by
// the 3 general boxes, 9 credits (team decision, Omar, 2026-12-01; the 4th box of 2026-11-28, Year 4
// Spring #8 on the Intensive copies and #7 on the ENGL1 copies, is deleted). The "XXXX XXX" gen-ed
// box is copied like any box (General education elective, team decision, Omar, 2026-11-28), so each
// copy stores the 135 credits of its Big Data sheet (Year 4 Spring 19 Intensive, 13 ENGL1).
const GENERAL_TEMPLATES = [
  {
    sheet: "Science_Intensive_General",
    bigData: "Science_Intensive_bigdata",
    english: "intensive",
    math: "precalculus",
    slots: 47,
    y3Box: 6,
    deletedBox: 8,
    y4Fall: 17,
    y4Spring: 19,
  },
  {
    sheet: "Science_ENGL1_General",
    bigData: "Science_ENGL1_Bigdata",
    english: "english_1",
    math: "precalculus",
    slots: 46,
    y3Box: 4,
    deletedBox: 7,
    y4Fall: 17,
    y4Spring: 13,
  },
  {
    sheet: "Math_ENGL1_General",
    bigData: "Math_ENGL1_Bigdata",
    english: "english_1",
    math: "calculus_1",
    slots: 45,
    y3Box: 4,
    deletedBox: 7,
    y4Fall: 17,
    y4Spring: 13,
  },
  {
    sheet: "Math_Intensive_General",
    bigData: "Math_Intensive_Bigdata",
    english: "intensive",
    math: "calculus_1",
    slots: 46,
    y3Box: 6,
    deletedBox: 8,
    y4Fall: 17,
    y4Spring: 19,
  },
];

// One template's slots as "year|term|position|content" (content = course code or pool name),
// with the slot's stored credits (course credits, or 3 for a pool whose members all have 3).
async function templateBoxes(sheet) {
  const { rows } = await client.query(
    `SELECT ps.study_year, ps.term_type, ps.position,
            coalesce(c.code, ep.name) AS content,
            coalesce(c.credits, (SELECT CASE WHEN min(mc.credits) = max(mc.credits)
                                             THEN min(mc.credits) * ep.choose_count END
                                   FROM elective_pool_course epc JOIN course mc ON mc.id = epc.course_id
                                  WHERE epc.elective_pool_id = ep.id))::int AS credits
       FROM plan_slot ps JOIN plan_template pt ON pt.id = ps.plan_template_id
       LEFT JOIN course c ON c.id = ps.course_id
       LEFT JOIN elective_pool ep ON ep.id = ps.elective_pool_id
      WHERE pt.source_sheet = $1`,
    [sheet],
  );
  return rows.map((r) => ({
    key: `${r.study_year}|${r.term_type}|${r.position}|${r.content}`,
    term: `${r.study_year}|${r.term_type}`,
    credits: r.credits,
  }));
}

test("old_cs general track: pool and 4 templates copied from the Big Data sheets (team decision 2026-11-28)", async () => {
  const { rows } = await client.query(
    `SELECT t.id, t.name, t.status FROM track t
       JOIN program p ON p.id = t.program_id JOIN bylaw b ON b.id = p.bylaw_id
      WHERE b.code = 'old_cs' AND p.code = 'CS' AND t.code = 'general'`,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, "General");
  assert.equal(rows[0].status, "active");
  const trackId = rows[0].id;

  const { rows: pools } = await client.query(
    `SELECT ep.id, ep.choose_count,
            array_agg(c.code ORDER BY c.code) AS codes,
            array_agg(DISTINCT c.credits) AS credits
       FROM elective_pool ep JOIN bylaw b ON b.id = ep.bylaw_id
       JOIN elective_pool_course epc ON epc.elective_pool_id = ep.id
       JOIN course c ON c.id = epc.course_id
      WHERE b.code = 'old_cs' AND ep.track_id = $1
      GROUP BY ep.id, ep.name, ep.choose_count`,
    [trackId],
  );
  assert.equal(pools.length, 1);
  assert.equal(pools[0].choose_count, 1);
  assert.deepEqual(
    pools[0].codes,
    [
      451, 452, 455, 456, 457, 458, 461, 462, 464, 465, 467, 471, 472, 475, 479,
    ].map((n) => `CSCI ${n}`),
  );
  assert.deepEqual(pools[0].credits, [3]);

  const { rows: templates } = await client.query(
    `SELECT source_sheet, english_path, math_path FROM plan_template
      WHERE track_id = $1 ORDER BY source_sheet`,
    [trackId],
  );
  const bySheet = (a, b) => (a.source_sheet < b.source_sheet ? -1 : 1);
  assert.deepEqual(
    templates.sort(bySheet),
    GENERAL_TEMPLATES.map((t) => ({
      source_sheet: t.sheet,
      english_path: t.english,
      math_path: t.math,
    })).sort(bySheet),
  );

  for (const t of GENERAL_TEMPLATES) {
    const general = await templateBoxes(t.sheet);
    const bigData = await templateBoxes(t.bigData);
    assert.equal(general.length, t.slots, t.sheet);
    const generalKeys = new Set(general.map((b) => b.key));
    const bigDataKeys = new Set(bigData.map((b) => b.key));
    assert.deepEqual(
      bigData
        .filter((b) => !generalKeys.has(b.key))
        .map((b) => b.key)
        .sort(),
      [
        `3|spring|${t.y3Box}|CSCI 461`,
        "4|spring|1|CSCI 467",
        "4|spring|4|Big Data track technical elective",
      ].sort(),
      t.sheet,
    );
    assert.deepEqual(
      general
        .filter((b) => !bigDataKeys.has(b.key))
        .map((b) => b.key)
        .sort(),
      [
        `3|spring|${t.y3Box}|General track elective`,
        "4|spring|1|General track elective",
        "4|spring|4|General track elective",
      ].sort(),
      t.sheet,
    );
    // The 4th box of 2026-11-28 is gone (team decision, Omar, 2026-12-01).
    assert.ok(
      !general.some((b) => b.key.startsWith(`4|spring|${t.deletedBox}|`)),
      t.sheet,
    );
    // Stored slot credits (the "XXXX XXX" gen-ed box included: 3 credits).
    const termCredits = (term) =>
      general
        .filter((b) => b.term === term)
        .reduce((sum, b) => sum + b.credits, 0);
    assert.equal(termCredits("3|spring"), 18, t.sheet);
    assert.equal(termCredits("4|fall"), t.y4Fall, t.sheet);
    assert.equal(termCredits("4|spring"), t.y4Spring, t.sheet);
    assert.equal(
      general.reduce((sum, b) => sum + b.credits, 0),
      135,
      t.sheet,
    );
  }

  const { rows: gaps } = await client.query(
    `SELECT category, status FROM data_gap
      WHERE category IN ('old_general_track_elective_pool', 'old_general_track_plan_template',
                         'old_general_track_big_data_copy', 'old_general_track_elective_credits')
      ORDER BY category`,
  );
  assert.deepEqual(gaps, [
    { category: "old_general_track_big_data_copy", status: "open" },
    // the bylaw's 12 credit hours against the 9 stored (team decision, Omar, 2026-12-01)
    { category: "old_general_track_elective_credits", status: "open" },
    { category: "old_general_track_elective_pool", status: "resolved" },
    { category: "old_general_track_plan_template", status: "resolved" },
  ]);
});

for (const [name, expression] of [
  ["null credit minimum", "min_credits_passed=NULL"],
  ["negative credit minimum", "min_credits_passed=-1"],
  ["credit rule with a course target", "required_course_id=course_id"],
  [
    "credit rule with a standing target",
    "standing_band_id=(SELECT id FROM standing_band WHERE bylaw_id=$2 AND level='senior')",
  ],
  [
    "credit rule with a placement target",
    "placement_id=(SELECT id FROM placement WHERE bylaw_id=$2 AND code='high_school_math')",
  ],
]) {
  test(`constraint rejects ${name}`, async () => {
    await client.query("BEGIN");
    try {
      const params = expression.includes("$2") ? [ruleId, bylawId] : [ruleId];
      await assert.rejects(
        client.query(`UPDATE requisite SET ${expression} WHERE id=$1`, params),
        (error) => error.code === "23514",
      );
    } finally {
      await client.query("ROLLBACK");
    }
  });
}

test("legacy types cannot also carry a credit minimum", async () => {
  await client.query("BEGIN");
  try {
    await assert.rejects(
      client.query(`UPDATE requisite SET min_credits_passed=87
      WHERE id=(SELECT id FROM requisite WHERE requisite_type='course' LIMIT 1)`),
      (error) => error.code === "23514",
    );
  } finally {
    await client.query("ROLLBACK");
  }
});

test("audit detects a wrong minimum even if rule counts and course coverage match", async () => {
  await client.query("BEGIN");
  try {
    await client.query(
      "UPDATE requisite SET min_credits_passed=86 WHERE id=$1",
      [ruleId],
    );
    const { errors } = await auditReferenceData(client);
    assert.ok(
      errors.some(
        (s) =>
          s.includes("missing or changed prerequisite") &&
          s.includes("CSC 493"),
      ),
    );
  } finally {
    await client.query("ROLLBACK");
  }
});

// The old general-education elective (team decision, Omar, 2026-11-28): pool "General education
// elective" with the old_cs NSCI / SSCI / HUMA courses of 3 credits (HUMA 101 and HUMA 102 left out),
// one box per old template at the "XXXX XXX" place; one NSCI 102 slot (B30) on the two Media ENGL1 sheets.
const GEN_ED_BOXES = {
  Science_Intensive_Media: "4|spring|6",
  Science_Intensive_bigdata: "4|spring|6",
  Math_Intensive_Media: "4|spring|6",
  Math_Intensive_Bigdata: "4|spring|6",
  Science_ENGL1_Media: "4|spring|1",
  Math_ENGL1_Media: "4|spring|1",
  Science_ENGL1_Bigdata: "4|fall|6",
  Math_ENGL1_Bigdata: "4|fall|6",
  Science_Intensive_General: "4|spring|6",
  Math_Intensive_General: "4|spring|6",
  Science_ENGL1_General: "4|fall|6",
  Math_ENGL1_General: "4|fall|6",
};

test("old_cs gen-ed pool, its XXXX XXX boxes and one NSCI 102 slot on the Media ENGL1 sheets (team decision 2026-11-28)", async () => {
  const { rows: pools } = await client.query(
    `SELECT ep.track_id, ep.choose_count,
            array_agg(c.code ORDER BY c.code) AS codes,
            array_agg(DISTINCT c.credits) AS credits
       FROM elective_pool ep JOIN bylaw b ON b.id = ep.bylaw_id
       JOIN elective_pool_course epc ON epc.elective_pool_id = ep.id
       JOIN course c ON c.id = epc.course_id
      WHERE b.code = 'old_cs' AND ep.name = 'General education elective'
      GROUP BY ep.id, ep.track_id, ep.choose_count`,
  );
  assert.equal(pools.length, 1);
  assert.equal(pools[0].track_id, null);
  assert.equal(pools[0].choose_count, 1);
  assert.deepEqual(pools[0].codes, [
    "HUMA 103",
    "NSCI 102",
    "SSCI 101",
    "SSCI 102",
    "SSCI 103",
    "SSCI 301",
  ]);
  assert.deepEqual(pools[0].credits, [3]);

  const { rows: boxes } = await client.query(
    `SELECT pt.source_sheet,
            string_agg(ps.study_year || '|' || ps.term_type || '|' || ps.position, ',') AS places
       FROM plan_slot ps JOIN plan_template pt ON pt.id = ps.plan_template_id
       JOIN elective_pool ep ON ep.id = ps.elective_pool_id
      WHERE ep.name = 'General education elective'
      GROUP BY pt.source_sheet`,
  );
  assert.deepEqual(
    Object.fromEntries(boxes.map((r) => [r.source_sheet, r.places])),
    GEN_ED_BOXES,
  );

  const { rows: nsci } = await client.query(
    `SELECT pt.source_sheet,
            string_agg(ps.study_year || '|' || ps.term_type || '|' || ps.position, ',') AS places
       FROM plan_slot ps JOIN plan_template pt ON pt.id = ps.plan_template_id
       JOIN course c ON c.id = ps.course_id
      WHERE c.code = 'NSCI 102' AND pt.source_sheet IN ('Science_ENGL1_Media', 'Math_ENGL1_Media')
      GROUP BY pt.source_sheet ORDER BY pt.source_sheet`,
  );
  assert.deepEqual(nsci, [
    { source_sheet: "Math_ENGL1_Media", places: "3|fall|4" },
    { source_sheet: "Science_ENGL1_Media", places: "3|fall|4" },
  ]);

  // every old template stores 135 credits (general: 3 general boxes since 2026-12-01), pool boxes at 3
  for (const sheet of Object.keys(GEN_ED_BOXES)) {
    const all = await templateBoxes(sheet);
    assert.ok(
      all.every((b) => Number.isInteger(b.credits)),
      sheet,
    );
    assert.equal(
      all.reduce((sum, b) => sum + b.credits, 0),
      135,
      sheet,
    );
    if (sheet === "Science_ENGL1_Media" || sheet === "Math_ENGL1_Media") {
      assert.equal(
        all
          .filter((b) => b.term === "4|fall")
          .reduce((s, b) => s + b.credits, 0),
        14,
        sheet,
      );
    }
  }
});

test("the 15 data gaps answered by the gen-ed and no-change decisions are resolved (team decision 2026-11-28)", async () => {
  const resolved = [
    "confirmed_equivalences",
    "new_csc_493_87_credits",
    "new_engl_univ_regulations",
    "new_other_programs_not_seeded",
    "new_school_certificate_prereq",
    "new_training_project_components",
    "new_training_project_credits",
    "official_class_size",
    "old_csci_322_credits",
    "old_csci_490_credits",
    "old_first_year",
    "old_gen_ed_elective_pool",
    "old_plan_nsci_102_twice",
    "old_school_certificate_placement",
    "repeat_after_w_or_inc",
  ];
  // kept open by these decisions: the Big Data copy (a team choice, not a source) and the
  // parked 2025 Track Compulsory placement
  const stillOpen = ["old_general_track_big_data_copy", "plan_2025_by_term"];
  const { rows } = await client.query(
    `SELECT category, status, notes FROM data_gap WHERE category = ANY($1) ORDER BY category`,
    [[...resolved, ...stillOpen]],
  );
  const byCategory = (a, b) => (a[0] < b[0] ? -1 : 1);
  assert.deepEqual(
    rows.map((r) => [r.category, r.status]).sort(byCategory),
    [
      ...resolved.map((c) => [c, "resolved"]),
      ...stillOpen.map((c) => [c, "open"]),
    ].sort(byCategory),
  );
  for (const r of rows.filter((x) => resolved.includes(x.category))) {
    assert.ok(
      r.notes.startsWith("Resolved by team decision (Omar, 2026-11-28)"),
      r.category,
    );
  }
});

// Re-running seed 001 must not undo or block rules that were edited in the app. The seed runs inside a
// transaction that is rolled back, so the database is left as it was.
const seed001 = await readFile(new URL("../seeds/001_bylaw-layer.sql", import.meta.url), "utf8");
const oldDefaultCap = async () =>
  (
    await client.query(
      `SELECT cl.max_credits FROM credit_limit cl JOIN bylaw b ON b.id = cl.bylaw_id
        WHERE b.code = 'old_cs' AND cl.priority = 4`,
    )
  ).rows[0].max_credits;

async function inRolledBackTransaction(body) {
  await client.query("BEGIN");
  try {
    await body();
  } finally {
    await client.query("ROLLBACK");
  }
}

test("seed 001 restores the seeded rules when no rule was ever edited in the app", async () => {
  await inRolledBackTransaction(async () => {
    await client.query("DELETE FROM audit_event WHERE action LIKE 'credit\\_limit.%'");
    await client.query(
      `UPDATE credit_limit SET max_credits = 12
        WHERE bylaw_id = (SELECT id FROM bylaw WHERE code = 'old_cs') AND priority = 4`,
    );
    await client.query(seed001);
    assert.equal(await oldDefaultCap(), 19);
  });
});

test("seed 001 leaves edited, added and removed rules alone once a rule edit is in the audit log", async () => {
  await inRolledBackTransaction(async () => {
    await client.query(
      `INSERT INTO audit_event (action, category, summary)
       VALUES ('credit_limit.imported', 'catalog', 'seed test')`,
    );
    await client.query(
      `UPDATE credit_limit SET max_credits = 12
        WHERE bylaw_id = (SELECT id FROM bylaw WHERE code = 'old_cs') AND priority = 4`,
    );
    await client.query(
      `INSERT INTO credit_limit (bylaw_id, priority, term_type, population, min_cgpa, max_cgpa,
                                 min_cgpa_inclusive, max_cgpa_inclusive, max_credits, source_reference)
       SELECT id, 9, 'fall_spring', 'default', 3.5, 4.0, true, true, 24, 'seed test'
         FROM bylaw WHERE code = 'old_cs'`,
    );
    await client.query(
      `DELETE FROM credit_limit
        WHERE bylaw_id = (SELECT id FROM bylaw WHERE code = 'bylaw_2025') AND priority = 10`,
    );
    await client.query(seed001);
    assert.equal(await oldDefaultCap(), 12);
    const { rows } = await client.query(
      `SELECT b.code, count(*)::int AS n FROM credit_limit cl JOIN bylaw b ON b.id = cl.bylaw_id
        GROUP BY b.code ORDER BY b.code`,
    );
    assert.deepEqual(rows, [
      { code: "bylaw_2025", n: 9 },
      { code: "old_cs", n: 7 },
    ]);
  });
});
