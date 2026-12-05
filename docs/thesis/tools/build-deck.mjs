// Builds the final pitch deck (12 slides) into ../../../deliverables/ACOPS-Pitch-Deck.pptx
//   node build-deck.mjs
// Figures and numbers come from the thesis (figures/ and Chapter 4). Run render-diagrams.mjs
// and capture-screenshots.mjs first if the figures are missing.
import pptxgen from "pptxgenjs";
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const fig = (n) => path.join(here, "..", "figures", n);
const outFile = path.join(here, "..", "..", "..", "..", "deliverables", "ACOPS-Pitch-Deck.pptx");
mkdirSync(path.dirname(outFile), { recursive: true });

const NAVY = "0B1F5C", INK = "1B2433", MUTED = "5B6575", LIGHT = "F3F5FA", ACCENT = "E07A1F", GREEN = "1F8A5B", RED = "B3261E", WHITE = "FFFFFF", RULE = "D5DAE6";
const HEAD = "Cambria", BODY = "Calibri";

function png(file) {
  const b = readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

const pres = new pptxgen();
pres.layout = "LAYOUT_WIDE"; // 13.33 x 7.5 in
pres.title = "ACOPS: Academic Course Offering Planning System";
pres.author = "ACOPS project team";
pres.theme = { headFontFace: HEAD, bodyFontFace: BODY };

pres.defineSlideMaster({
  title: "TITLE_SLIDE",
  background: { color: NAVY },
  objects: [],
});
pres.defineSlideMaster({
  title: "CONTENT",
  background: { color: WHITE },
  objects: [
    { text: { text: "ACOPS · Nile University Computer Science · Fall 2026", options: { x: 0.6, y: 7.05, w: 7, h: 0.3, fontFace: BODY, fontSize: 10, color: MUTED, margin: 0 } } },
  ],
  slideNumber: { x: 12.2, y: 7.05, w: 0.6, h: 0.3, fontFace: BODY, fontSize: 10, color: MUTED, align: "right" },
});

const title = (slide, text) =>
  slide.addText(text, { x: 0.6, y: 0.35, w: 12.1, h: 0.95, fontFace: HEAD, fontSize: 34, bold: true, color: NAVY, valign: "top", margin: 0, isTextBox: true });

const card = (slide, x, y, w, h, fill = LIGHT) =>
  slide.addShape(pres.ShapeType.roundRect, { x, y, w, h, rectRadius: 0.12, fill: { color: fill }, line: { color: RULE, width: 0.75 } });

function stat(slide, x, y, w, big, label, color = NAVY) {
  card(slide, x, y, w, 1.75);
  slide.addText(big, { x: x + 0.25, y: y + 0.15, w: w - 0.5, h: 0.95, fontFace: HEAD, fontSize: 48, bold: true, color, margin: 0, valign: "middle", isTextBox: true });
  slide.addText(label, { x: x + 0.25, y: y + 1.1, w: w - 0.5, h: 0.55, fontFace: BODY, fontSize: 14, color: INK, margin: 0, valign: "top", isTextBox: true });
}

function image(slide, file, x, y, maxW, maxH) {
  const { w, h } = png(file);
  const s = Math.min(maxW / w, maxH / h);
  const iw = w * s, ih = h * s;
  slide.addImage({ path: file, x: x + (maxW - iw) / 2, y: y + (maxH - ih) / 2, w: iw, h: ih });
}

const bullets = (slide, items, x, y, w, h, size = 16) =>
  slide.addText(
    items.map((t, i) => ({ text: t, options: { bullet: true, breakLine: i < items.length - 1, paraSpaceAfter: 8 } })),
    { x, y, w, h, fontFace: BODY, fontSize: size, color: INK, valign: "top", margin: 0, isTextBox: true },
  );

// ---------- 1. Title ----------
let s = pres.addSlide({ masterName: "TITLE_SLIDE" });
s.addText("ACOPS", { x: 0.8, y: 1.5, w: 11.5, h: 1.2, fontFace: HEAD, fontSize: 66, bold: true, color: WHITE, margin: 0, isTextBox: true });
s.addText("Knowing how many sections each course needs", { x: 0.8, y: 2.75, w: 11.5, h: 0.9, fontFace: HEAD, fontSize: 34, color: "CADCFC", margin: 0, isTextBox: true });
s.addText("An explainable course-offering forecast for the Computer Science program at Nile University", { x: 0.8, y: 3.75, w: 10.5, h: 0.8, fontFace: BODY, fontSize: 20, color: WHITE, margin: 0, isTextBox: true });
s.addText("Omar Tarek Amer · Hamza Salah · Kamel Walid · Ayman Essam · Abdelrahman Bassem", { x: 0.8, y: 5.6, w: 11.5, h: 0.4, fontFace: BODY, fontSize: 16, color: WHITE, margin: 0, isTextBox: true });
s.addText("Senior Project I · Fall 2026", { x: 0.8, y: 6.05, w: 11.5, h: 0.4, fontFace: BODY, fontSize: 16, color: "CADCFC", margin: 0, isTextBox: true });
s.addNotes("Open with the one-sentence story: each term a coordinator must decide how many sections of each course to open, and today the count is made by hand. ACOPS makes that count from the program's own rules, shows the evidence behind every number, and keeps the human decision separate. Introduce the team and say that every member can answer questions on architecture, data, the forecast and its limits.");

// ---------- 2. Problem ----------
s = pres.addSlide({ masterName: "CONTENT" });
title(s, "Each term the offering is counted by hand");
stat(s, 0.6, 1.6, 3.9, "726", "Computer Science students whose next-term demand must be worked out");
stat(s, 4.7, 1.6, 3.9, "70,357", "registration rows from 2016 to 2026 in spreadsheets");
stat(s, 8.8, 1.6, 3.9, "2", "bylaws with different rules, never added together", ACCENT);
bullets(s, [
  "Demand depends on the study-plan sheet, the prerequisite chain and the credit cap of each student.",
  "A hand count is slow, cannot be reproduced and is hard to defend to a department chair.",
  "Students pay for it: a course that closes or never opens delays graduation.",
], 0.6, 3.75, 12.1, 2.9, 20);
s.addNotes("The pain: three rule sources interact for every student. A coordinator cannot reproduce the count or explain it. Students lose time when a needed course is not opened. Numbers: 726 active Computer Science students, 70,357 registration rows, two bylaws that are independent, so their headcounts are never summed.");

// ---------- 3. Gap ----------
s = pres.addSlide({ masterName: "CONTENT" });
title(s, "Existing tools do not fit this program");
card(s, 0.6, 1.55, 5.9, 5.1);
s.addText("What exists", { x: 0.9, y: 1.7, w: 5.3, h: 0.5, fontFace: HEAD, fontSize: 24, bold: true, color: NAVY, margin: 0, isTextBox: true });
bullets(s, [
  "Timetabling is mature, but it starts from sections that are already decided (UniTime, Purdue).",
  "Demand forecasting products exist, but they are commercial, closed and tied to a student information system (vendor claims).",
  "Research models learn from several years of registration behaviour.",
], 0.9, 2.3, 5.3, 4.2, 16);
card(s, 6.8, 1.55, 5.9, 5.1, "FFFFFF");
s.addText("What this program needs", { x: 7.1, y: 1.7, w: 5.3, h: 0.5, fontFace: HEAD, fontSize: 24, bold: true, color: ACCENT, margin: 0, isTextBox: true });
bullets(s, [
  "The rules of both bylaws and the plan sheets applied exactly, not approximated.",
  "A forecast that works from one extract with letter grades only.",
  "Every number traceable to the rule that produced it.",
  "The human decision kept apart from the forecast, with an audit trail.",
], 7.1, 2.3, 5.3, 4.2, 16);
s.addNotes("Be careful with claims: the commercial descriptions come from vendor pages and are claims, not independent evidence. The gap is not that nothing forecasts demand. It is that nothing transparent is built on this program's own bylaws and data. Sources: Schaerf 1999, Rudova et al. 2011, Shao et al. 2022, Khan and Polyzou 2024, UniTime, Ad Astra, Coursedog.");

// ---------- 4. System ----------
s = pres.addSlide({ masterName: "CONTENT" });
title(s, "One system for four roles");
image(s, fig("architecture.png"), 0.6, 1.5, 6.6, 5.3);
bullets(s, [
  "React app in English and Arabic, light and dark.",
  "Node.js API holds every rule; the browser is never trusted for a role.",
  "PostgreSQL with 31 tables: reference data, student record, forecasts, decisions, audit.",
  "Students, advisors, coordinators and administrators see only what their role allows.",
  "The AI explanation service is designed, not built (dashed).",
], 7.5, 1.7, 5.2, 4.9, 16);
s.addNotes("Walk the diagram top to bottom: the browser talks only to the Node API; the API reads the role from the database on every request; the forecast engine runs inside the API; command-line scripts load the data. The dashed box is the explanation service. Say plainly that it is designed and not implemented.");

// ---------- 5. Intelligence ----------
s = pres.addSlide({ masterName: "CONTENT" });
title(s, "Every number is a sum of traceable probabilities");
image(s, fig("activity-forecast.png"), 0.6, 1.45, 3.4, 5.4);
s.addText("headcount = Σ p", { x: 4.5, y: 1.6, w: 8.2, h: 0.8, fontFace: "Courier New", fontSize: 36, bold: true, color: NAVY, margin: 0, isTextBox: true });
s.addText("sections = ⌈ headcount ÷ class size ⌉", { x: 4.5, y: 2.45, w: 8.2, h: 0.8, fontFace: "Courier New", fontSize: 24, bold: true, color: ACCENT, margin: 0, isTextBox: true });
bullets(s, [
  "p comes from eight ordered rules: exclusions, history checks, then probability.",
  "A credit-cap walk trims what a student could not register.",
  "Rates from the program's own history only where the rules leave real doubt.",
  "Every stored line says which rule set it; a second run reproduces every number.",
], 4.5, 3.55, 8.2, 3.2, 16);
s.addNotes("This is the intelligent part and it is implemented. It is deliberately not a trained model: only one extract was available, the bylaws are exact rules that a model would only approximate, and the coordinator must be able to say why a number is what it is. Rates are used for the share of students who fail a course they are taking now, and for courses that become available if prerequisites in progress are passed. The explanation layer may describe a number but never compute one.");

// ---------- 6. Live scenario ----------
s = pres.addSlide({ masterName: "CONTENT" });
title(s, "The hero scenario: run, review, decide");
image(s, fig("shot-coordinator-run-details.png"), 0.6, 1.5, 6.0, 3.75);
image(s, fig("shot-coordinator-decisions.png"), 6.75, 1.5, 6.0, 3.75);
s.addText("1  Run the Fall 2026 forecast: 50 courses, one transaction, about 1.2 seconds", { x: 0.6, y: 5.5, w: 12.1, h: 0.4, fontFace: BODY, fontSize: 16, color: INK, margin: 0, isTextBox: true });
s.addText("2  Review headcount and implied sections; incomplete courses are flagged", { x: 0.6, y: 5.95, w: 12.1, h: 0.4, fontFace: BODY, fontSize: 16, color: INK, margin: 0, isTextBox: true });
s.addText("3  Save the opening decision: stored apart from the forecast, approver from the session", { x: 0.6, y: 6.4, w: 12.1, h: 0.4, fontFace: BODY, fontSize: 16, color: INK, margin: 0, isTextBox: true });
s.addNotes("Demo live here. Sign in as the coordinator, open Forecast runs, start a run for Fall 2026 with Summer 2026 as the cutoff, open the run details, then Decisions, and save a decision for a core course. Point out that the headcount and sections are read-only and the approver comes from the session. If the live demo fails, these two screenshots are from the running system on a copy of the real data.");

// ---------- 7. Results ----------
s = pres.addSlide({ masterName: "CONTENT" });
title(s, "First measurement on real registrations");
s.addChart(pres.charts.BAR, [{ name: "WAPE", labels: ["V0 none", "V1 all, any", "V2 all, tried", "V3 two years", "V4 previous year"], values: [0.561, 0.919, 0.551, 0.511, 0.495] }], {
  x: 0.6, y: 1.5, w: 6.6, h: 5.2, barDir: "col", chartColors: [NAVY],
  showTitle: true, title: "Weighted error by rule variant, Fall 2026 (lower is better)", titleFontSize: 14, titleColor: INK, titleFontFace: BODY,
  showValue: true, dataLabelPosition: "outEnd", dataLabelFontSize: 12, dataLabelColor: INK, dataLabelFormatCode: "0.000",
  catAxisLabelFontSize: 11, catAxisLabelColor: INK, valAxisLabelFontSize: 11, valAxisLabelColor: MUTED,
  valAxisMaxVal: 1, valAxisMinVal: 0, valGridLine: { color: RULE, size: 0.5 }, catGridLine: { style: "none" }, showLegend: false,
});
stat(s, 7.5, 1.5, 5.2, "1,790", "forecast against 2,274 registered; weighted error 0.496");
stat(s, 7.5, 3.4, 5.2, "15 / 22", "courses imply the same lecture sections as the registrations (20 of 22 within one)", GREEN);
s.addText("Variant chosen on the same term it is measured on, so the error is optimistic.", { x: 7.5, y: 5.4, w: 5.2, h: 0.9, fontFace: BODY, fontSize: 14, italic: true, color: MUTED, margin: 0, isTextBox: true });
s.addNotes("The measurement: the engine reads only data up to Summer 2026; the reference is the Fall 2026 registrations in the same extract. V0 is before carry-over; V1 over-counted by more than 40 percent and is a negative result worth reporting; V4, carrying over courses failed or withdrawn in the previous year, was best. This is not an accuracy claim: the registrations include students off their plan, and the variant was chosen on the same term. For a coordinator the sections matter most, and the forecast gives the same lecture sections in 15 of 22 courses and within one in 20.");

// ---------- 8. Gaps ----------
s = pres.addSlide({ masterName: "CONTENT" });
title(s, "Where it is right, and why it is wrong elsewhere");
const hdr = (t) => ({ text: t, options: { bold: true, color: WHITE, fill: { color: NAVY }, fontFace: BODY, fontSize: 14 } });
const cell = (t, o = {}) => ({ text: t, options: { fontFace: BODY, fontSize: 14, color: INK, ...o } });
s.addTable(
  [
    [hdr("Course"), hdr("Forecast"), hdr("Registered"), hdr("Reading")],
    [cell("CSCI 311"), cell("204"), cell("228"), cell("Close", { color: GREEN, bold: true })],
    [cell("CSCI 313"), cell("200"), cell("229"), cell("Close", { color: GREEN, bold: true })],
    [cell("CSCI 322"), cell("201"), cell("221"), cell("Close", { color: GREEN, bold: true })],
    [cell("COMM 401"), cell("153"), cell("104"), cell("Over", { color: RED, bold: true })],
    [cell("CSCI 495"), cell("54"), cell("256"), cell("Under", { color: RED, bold: true })],
    [cell("CSCI 417"), cell("1"), cell("55"), cell("Elective", { color: RED, bold: true })],
  ],
  { x: 0.6, y: 1.6, w: 6.4, colW: [1.9, 1.4, 1.6, 1.5], rowH: 0.62, border: { type: "solid", color: RULE, pt: 0.75 }, valign: "middle" },
);
card(s, 7.3, 1.6, 5.4, 4.65);
s.addText("Why the gaps", { x: 7.55, y: 1.75, w: 4.9, h: 0.5, fontFace: HEAD, fontSize: 22, bold: true, color: ACCENT, margin: 0, isTextBox: true });
bullets(s, [
  "Senior project: registrants have a median of 93 passed credits against the 99 we coded. Which rule applies is the registrar's call.",
  "Electives and general education: students choose among courses the sheet does not name.",
  "Courses the import could not match carry credits we do not count.",
], 7.55, 2.35, 4.9, 3.8, 15);
s.addNotes("This slide shows we understand the limits. Core courses are close. The failures are not random: they point at a credit rule that disagrees with practice, at electives and general-education choices where per-course numbers cannot match by design, and at course codes the import could not match. We did not change the credit rule, because which rule the program applies is a question for the registrar.");

// ---------- 9. Impact ----------
s = pres.addSlide({ masterName: "CONTENT" });
title(s, "What changes for each person");
const roles = [
  ["C", "Coordinator", "Sees headcount, implied sections and the rule behind each number, and decides with evidence."],
  ["S", "Student", "Sees the courses expected next term and whether a prerequisite is blocking."],
  ["A", "Advisor", "Sees progress and expected courses of assigned students only."],
  ["M", "Administrator", "Keeps rules, accounts and imports correct, with every change audited."],
];
roles.forEach(([letter, name, text], i) => {
  const x = 0.6 + (i % 2) * 6.2, y = 1.6 + Math.floor(i / 2) * 2.45;
  card(s, x, y, 5.9, 2.2);
  s.addShape(pres.ShapeType.ellipse, { x: x + 0.3, y: y + 0.3, w: 0.8, h: 0.8, fill: { color: NAVY }, line: { color: NAVY } });
  s.addText(letter, { x: x + 0.3, y: y + 0.3, w: 0.8, h: 0.8, fontFace: HEAD, fontSize: 28, bold: true, color: WHITE, align: "center", valign: "middle", margin: 0, isTextBox: true });
  s.addText(name, { x: x + 1.3, y: y + 0.3, w: 4.4, h: 0.5, fontFace: HEAD, fontSize: 22, bold: true, color: NAVY, margin: 0, isTextBox: true });
  s.addText(text, { x: x + 1.3, y: y + 0.85, w: 4.4, h: 1.2, fontFace: BODY, fontSize: 16, color: INK, margin: 0, valign: "top", isTextBox: true });
});
s.addText("A prototype today: not deployed, not yet tested with users.", { x: 0.6, y: 6.5, w: 12.1, h: 0.4, fontFace: BODY, fontSize: 14, italic: true, color: MUTED, margin: 0, isTextBox: true });
s.addNotes("Impact if deployed. Be honest that this is a prototype: it runs locally, has 274 automated tests that pass and a 25-step scenario on real data, but has not been deployed and has not been tested with coordinators or advisors yet.");

// ---------- 10. Responsible ----------
s = pres.addSlide({ masterName: "CONTENT" });
title(s, "Responsible use: a person decides");
const cols = [
  ["A human decides", ["The forecast is read-only.", "The decision is stored apart, approver from the session.", "Any explanation would be advisory."]],
  ["Data is protected", ["Identifiers anonymized by the data owner.", "Students see only themselves; advisors only their students.", "Extract never in the repository; logs redact secrets."]],
  ["Limits are stated", ["No individual is ranked or refused by the forecast.", "Irregular students are not modelled (Phase 2).", "The explanation service is not built."]],
];
cols.forEach(([head, items], i) => {
  const x = 0.6 + i * 4.15;
  card(s, x, 1.6, 3.95, 4.9);
  s.addText(head, { x: x + 0.25, y: 1.8, w: 3.45, h: 0.5, fontFace: HEAD, fontSize: 22, bold: true, color: NAVY, margin: 0, isTextBox: true });
  bullets(s, items, x + 0.25, 2.5, 3.45, 3.8, 15);
});
s.addNotes("Who could be harmed: the forecast gives counts per course, not decisions about individuals, so harm is indirect. A course serving students on irregular paths could be under-forecast; we say so. The known privacy trade-off: students sign in with the university ID alone, a decision the project lead accepted for the prototype; before a real deployment a second factor is needed.");

// ---------- 11. Roadmap ----------
s = pres.addSlide({ masterName: "CONTENT" });
title(s, "What we would do with three more months");
const steps = [
  ["1", "Build the explanation service", "Bylaw corpus, retrieval, generation from evidence only."],
  ["2", "Settle the open rules", "Senior-project credits, unmatched codes, class sizes."],
  ["3", "Measure on history", "Several terms, a held-out semester, calibrated probabilities."],
  ["4", "Test with users", "A coordinator and an advisor, with consent."],
  ["5", "Deploy", "Production database, HTTPS, upload of the extract."],
];
steps.forEach(([n, head, text], i) => {
  const y = 1.55 + i * 1.02;
  s.addShape(pres.ShapeType.ellipse, { x: 0.6, y, w: 0.7, h: 0.7, fill: { color: i === 0 ? ACCENT : NAVY }, line: { color: i === 0 ? ACCENT : NAVY } });
  s.addText(n, { x: 0.6, y, w: 0.7, h: 0.7, fontFace: HEAD, fontSize: 22, bold: true, color: WHITE, align: "center", valign: "middle", margin: 0, isTextBox: true });
  s.addText(head, { x: 1.6, y: y - 0.02, w: 4.6, h: 0.75, fontFace: HEAD, fontSize: 20, bold: true, color: NAVY, valign: "middle", margin: 0, isTextBox: true });
  s.addText(text, { x: 6.3, y: y - 0.02, w: 6.4, h: 0.75, fontFace: BODY, fontSize: 16, color: INK, valign: "middle", margin: 0, isTextBox: true });
});
s.addNotes("One realistic next step first: the explanation service, because it was the promise we did not meet. Then the data questions that limit accuracy, then measurement on real history, then users, then deployment. Phase 2 (advising, per-student plans, dynamic blocks) follows after that.");

// ---------- 12. Close ----------
s = pres.addSlide({ masterName: "TITLE_SLIDE" });
s.addText("A forecast every number of which can be questioned", { x: 0.8, y: 2.0, w: 11.7, h: 1.6, fontFace: HEAD, fontSize: 44, bold: true, color: WHITE, margin: 0, valign: "top", isTextBox: true });
s.addText("Questions", { x: 0.8, y: 4.0, w: 11.7, h: 0.8, fontFace: HEAD, fontSize: 30, color: "CADCFC", margin: 0, isTextBox: true });
s.addText("Architecture · data and privacy · the forecast and its evaluation · fairness · limitations", { x: 0.8, y: 5.0, w: 11.7, h: 0.5, fontFace: BODY, fontSize: 18, color: WHITE, margin: 0, isTextBox: true });
s.addNotes("Close with the one-sentence takeaway. Every teammate should be ready to defend: the technical architecture, how data and privacy are handled, why the forecast is rule-based and how it was evaluated, the fairness and bias considerations, and the limitations, including that the explanation service is not built.");

await pres.writeFile({ fileName: outFile });

// pptxgenjs adds folder entries to the zip; cloud viewers can refuse such files, so remove them.
import JSZip from "jszip";
import { writeFileSync } from "node:fs";
const source = await JSZip.loadAsync(readFileSync(outFile));
const clean = new JSZip();
for (const [name, file] of Object.entries(source.files)) if (!file.dir) clean.file(name, await file.async("nodebuffer"), { createFolders: false });
writeFileSync(outFile, await clean.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
console.log("wrote", outFile);
