// Draws the data charts (SVG in headless Chromium) to ../figures/chart-*.png.
// Every number is read from the thesis tables or timings.json; none is typed here except the counts quoted from Table 4.1 and the brief.
import { chromium } from "playwright-core";
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const md = (f) => readFileSync(path.join(root, f), "utf8");
const table = (file, key) => {
  const lines = md(file).split("\n");
  const i = lines.findIndex((l) => l.startsWith(`Table: {tbl:${key}}`));
  const rows = [];
  for (let j = i + 1; j < lines.length; j++) {
    if (!lines[j].startsWith("|")) { if (rows.length) break; else continue; }
    if (/^\|[\s:|-]+\|?\s*$/.test(lines[j])) continue;
    rows.push(lines[j].replace(/^\||\|\s*$/g, "").split("|").map((c) => c.trim()));
  }
  return rows.slice(1);
};
const num = (s) => Number(String(s).replace(/[^\d.]/g, ""));
const C = { navy: "#1F3A6E", teal: "#2A9D8F", amber: "#E9A23B", red: "#C8553D", grey: "#9AA5B1", ink: "#1B2430", light: "#E6EAF0", blue: "#4F7CAC" };
const F = `font-family="Calibri, Arial, sans-serif"`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const wrap = (w, h, title, sub, inner) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" ${F}><rect width="${w}" height="${h}" fill="#fff"/>
<text x="24" y="32" font-size="19" font-weight="700" fill="${C.ink}">${esc(title)}</text>
${sub ? `<text x="24" y="54" font-size="13" fill="#5B6675">${esc(sub)}</text>` : ""}${inner}</svg>`;
const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size ?? 12}" fill="${o.fill ?? C.ink}" text-anchor="${o.anchor ?? "start"}" ${o.bold ? 'font-weight="700"' : ""}>${esc(s)}</text>`;

// horizontal bar chart: items [{label, value, color}]
function hbars(title, sub, items, { w = 760, fmt = (v) => v.toLocaleString("en-US"), max } = {}) {
  const left = 200, top = 76, bh = 26, gap = 12, right = 70;
  const m = max ?? Math.max(...items.map((i) => i.value));
  const h = top + items.length * (bh + gap) + 20;
  let s = "";
  items.forEach((it, k) => {
    const y = top + k * (bh + gap), len = ((w - left - right) * it.value) / m;
    s += T(left - 10, y + 18, it.label, { anchor: "end" }) + `<rect x="${left}" y="${y}" width="${len}" height="${bh}" rx="3" fill="${it.color ?? C.navy}"/>` + T(left + len + 8, y + 18, fmt(it.value), { bold: true });
  });
  return wrap(w, h, title, sub, s);
}
// vertical grouped bars: cats[], series [{name,color,values[]}]
function vbars(title, sub, cats, series, { w = 820, h = 420, ytitle = "", legend } = {}) {
  const l = 64, r = 24, t = legend === false ? 74 : 84, b = 70, pw = w - l - r, ph = h - t - b;
  const max = Math.ceil(Math.max(...series.flatMap((s) => s.values)) / 50) * 50;
  let s = "";
  for (let k = 0; k <= 5; k++) {
    const v = (max * k) / 5, y = t + ph - (ph * k) / 5;
    s += `<line x1="${l}" x2="${w - r}" y1="${y}" y2="${y}" stroke="${C.light}"/>` + T(l - 8, y + 4, Math.round(v), { anchor: "end", fill: "#5B6675" });
  }
  const gw = pw / cats.length, bw = Math.min(34, (gw - 16) / series.length);
  cats.forEach((c, i) => {
    series.forEach((se, j) => {
      const x = l + i * gw + (gw - bw * series.length) / 2 + j * bw, bh2 = (ph * se.values[i]) / max;
      s += `<rect x="${x}" y="${t + ph - bh2}" width="${bw - 2}" height="${bh2}" rx="2" fill="${se.color}"/>` + T(x + (bw - 2) / 2, t + ph - bh2 - 5, se.values[i], { anchor: "middle", size: 10 });
    });
    s += T(l + i * gw + gw / 2, t + ph + 18, c, { anchor: "middle", size: 11 });
  });
  if (legend !== false) series.forEach((se, j) => { s += `<rect x="${l + j * 130}" y="62" width="12" height="12" fill="${se.color}"/>` + T(l + j * 130 + 18, 73, se.name); });
  if (ytitle) s += `<text transform="translate(16 ${t + ph / 2}) rotate(-90)" font-size="12" fill="#5B6675" text-anchor="middle">${ytitle}</text>`;
  return wrap(w, h, title, sub, s);
}
// donut: items [{label,value,color}]
function donut(title, sub, items, { w = 760, centre } = {}) {
  const cx = 210, cy = 210, R = 120, r = 70, h = 400, tot = items.reduce((a, i) => a + i.value, 0);
  let a0 = -Math.PI / 2, s = "";
  items.forEach((it) => {
    const a1 = a0 + (2 * Math.PI * it.value) / tot, big = a1 - a0 > Math.PI ? 1 : 0;
    const p = (rad, a) => `${cx + rad * Math.cos(a)} ${cy + rad * Math.sin(a)}`;
    s += `<path d="M${p(R, a0)} A${R} ${R} 0 ${big} 1 ${p(R, a1)} L${p(r, a1)} A${r} ${r} 0 ${big} 0 ${p(r, a0)} Z" fill="${it.color}" stroke="#fff" stroke-width="2"/>`;
    a0 = a1;
  });
  s += T(cx, cy - 2, tot.toLocaleString("en-US"), { anchor: "middle", size: 24, bold: true }) + T(cx, cy + 18, centre ?? "total", { anchor: "middle", fill: "#5B6675" });
  items.forEach((it, k) => {
    const y = 130 + k * 36;
    s += `<rect x="400" y="${y - 12}" width="14" height="14" rx="2" fill="${it.color}"/>` + T(422, y, `${it.label}`, { size: 14 }) + T(w - 30, y, `${it.value.toLocaleString("en-US")}  (${((100 * it.value) / tot).toFixed(1)}%)`, { anchor: "end", size: 14, bold: true });
  });
  return wrap(w, h, title, sub, s);
}

const charts = {};

// 1 WAPE of the five variants (Table 4.4)
{
  const rows = table("chapters/04-ai-methodology.md", "variants");
  const items = rows.map((r) => ({ label: r[0].replace(" (adopted)", ""), value: num(r[4]), color: r[0].includes("adopted") ? C.teal : C.navy }));
  charts["chart-wape"] = vbars("Weighted absolute error by rule variant, Fall 2026", "Lower is better. The adopted variant V4 is in green. Error is optimistic: the variant was chosen on the same term.", items.map((i) => i.label), [{ name: "WAPE x 100", color: C.navy, values: items.map((i) => Math.round(i.value * 100)) }], { h: 380, ytitle: "WAPE x 100", legend: false })
    .replace(/fill="#1F3A6E" /g, (m) => m); // single series colour; adopted bar recoloured below
  charts["chart-wape"] = charts["chart-wape"].replace(/(<rect x="[\d.]+" y="[\d.]+" width="[\d.]+" height="[\d.]+" rx="2" )fill="#1F3A6E"(\/>(?:(?!<rect)[\s\S])*?<text[^>]*>[^<]*<\/text><text[^>]*>V4<\/text>)/, "$1fill=\"#2A9D8F\"$2");
}
// 2 forecast vs registered (Table 4.5)
{
  const rows = table("chapters/04-ai-methodology.md", "percourse");
  charts["chart-percourse"] = vbars("Forecast and registrations, selected courses, Fall 2026", "Students per course. Registered counts come from the registrar extract.", rows.map((r) => r[0]), [{ name: "Forecast", color: C.navy, values: rows.map((r) => num(r[1])) }, { name: "Registered", color: C.amber, values: rows.map((r) => num(r[2])) }], { w: 900, h: 440, ytitle: "Students" });
}
// 3 grades after loading (Table 4.1 'After loading' row)
{
  const row = table("chapters/04-ai-methodology.md", "dataset").find((r) => r[0] === "After loading")[1];
  const get = (w) => num(row.match(new RegExp(`([\\d,]+) ${w}`))[1]);
  charts["chart-outcomes"] = donut("Enrollment outcomes after loading", "31,125 enrollments: one per student, course and term", [
    { label: "Passed", value: get("passed"), color: C.teal }, { label: "Active (current term)", value: get("active"), color: C.blue },
    { label: "Withdrawn", value: get("withdrawn"), color: C.amber }, { label: "Failed", value: get("failed"), color: C.red }, { label: "Unresolved", value: get("unresolved"), color: C.grey }], { centre: "enrollments" });
}
// 4 students by programme and inferred track (counts in section 4.4 and the project brief)
charts["chart-students"] = hbars("Students in the registration extract", "1,005 students; the forecast covers the 726 Computer Science students", [
  { label: "Computer Science", value: 726, color: C.navy }, { label: "Artificial Intelligence", value: 187, color: C.grey }, { label: "Biomedical Informatics", value: 92, color: C.grey },
]);
charts["chart-tracks"] = hbars("Inferred track of the 726 Computer Science students", "From the electives each student has taken; students with no track share the General sheet", [
  { label: "No track yet", value: 368, color: C.grey }, { label: "Big Data", value: 268, color: C.navy }, { label: "General (both)", value: 53, color: C.teal }, { label: "Media", value: 37, color: C.amber },
]);
// 5 tests (Table 5.2)
{
  const rows = table("chapters/05-implementation.md", "suites").filter((r) => r[0] !== "Total");
  charts["chart-tests"] = hbars("Automated tests by suite", "274 tests in total; all pass on a fresh database", rows.map((r) => ({ label: r[0].replace(/ \(\d+ files\)/, ""), value: num(r[1]), color: C.navy })));
}
// 6 request times (Table 5.3)
{
  const rows = table("chapters/05-implementation.md", "perf");
  const cats = rows.map((r) => r[0].replace(/ \(.*\)/, "").replace(/, three runs/, "").replace("Administrator: ", "Admin: ").replace("Course rows of a run", "Course rows").replace("Terms for the coordinator", "Terms").replace("Forecast run, three runs","Forecast run"));
  const med = rows.map((r) => num(r[1])), p95 = rows.map((r) => num(r[2]));
  const items = rows.map((r, k) => ({ label: cats[k], value: p95[k], color: C.amber, med: med[k] }));
  const w = 800, left = 230, top = 84, bh = 22, gap = 14, h = top + items.length * (bh * 2 + gap) + 20, m = Math.max(...p95);
  let s = `<rect x="${left}" y="60" width="12" height="12" fill="${C.navy}"/>` + T(left + 18, 71, "Median") + `<rect x="${left + 90}" y="60" width="12" height="12" fill="${C.amber}"/>` + T(left + 108, 71, "95th percentile");
  items.forEach((it, k) => {
    const y = top + k * (bh * 2 + gap);
    s += T(left - 10, y + bh + 4, it.label, { anchor: "end" });
    [[it.med, C.navy, 0], [it.value, C.amber, bh]].forEach(([v, col, dy]) => {
      const len = ((w - left - 90) * v) / m;
      s += `<rect x="${left}" y="${y + dy}" width="${Math.max(len, 2)}" height="${bh - 3}" rx="2" fill="${col}"/>` + T(left + len + 6, y + dy + 14, `${v.toLocaleString("en-US")} ms`, { size: 11 });
    });
  });
  charts["chart-perf"] = wrap(w, h, "Measured request times", "Development machine, database on the same machine; 25 calls per read", s);
}
// 7 Gantt + status (Table A.1)
{
  const rows = table("appendices/A-plan.md", "gantt");
  const col = (st) => (st.startsWith("Done") ? C.teal : st.startsWith("Partial") || st.startsWith("In progress") || st.startsWith("Prototype") ? C.amber : C.red);
  const w = 980, left = 330, top = 118, rh = 21, pw = w - left - 30, h = top + rows.length * rh + 40;
  let s = "";
  for (let k = 1; k <= 12; k++) {
    const x = left + (pw * (k - 1)) / 12;
    s += `<line x1="${x}" x2="${x}" y1="${top - 10}" y2="${top + rows.length * rh}" stroke="${C.light}"/>` + T(x + pw / 24, top - 14, `W${k}`, { anchor: "middle", size: 10, fill: "#5B6675" });
  }
  rows.forEach((r, k) => {
    const [a, b] = r[3].split("-").map(Number), y = top + k * rh;
    s += T(left - 8, y + 14, `${r[0]}  ${r[1].length > 44 ? r[1].slice(0, 43) + "…" : r[1]}`, { anchor: "end", size: 10.5 });
    s += `<rect x="${left + (pw * (a - 1)) / 12 + 1}" y="${y + 3}" width="${(pw * (b - a + 1)) / 12 - 2}" height="${rh - 7}" rx="3" fill="${col(r[5])}"/>`;
  });
  [["Done", C.teal], ["Partial or in progress", C.amber], ["Not done", C.red]].forEach(([n, c], k) => { s += `<rect x="${left + k * 170}" y="62" width="12" height="12" fill="${c}"/>` + T(left + k * 170 + 18, 73, n); });
  charts["chart-gantt"] = wrap(w, h, "Project plan: 24 tasks over 12 weeks", "Bar colour is the status on 5 December 2026", s);
  const count = { Done: 0, "Partial or in progress": 0, "Not done": 0 };
  rows.forEach((r) => { const c = col(r[5]); count[c === C.teal ? "Done" : c === C.amber ? "Partial or in progress" : "Not done"]++; });
  charts["chart-status"] = donut("Task status at the end of Phase 1", "24 planned tasks", [{ label: "Done", value: count.Done, color: C.teal }, { label: "Partial or in progress", value: count["Partial or in progress"], color: C.amber }, { label: "Not done", value: count["Not done"], color: C.red }], { centre: "tasks" });
}
// 8 risk matrix (Table C.1)
{
  const rows = table("appendices/C-risk-ethics.md", "risks");
  const lv = { Low: 0, Medium: 1, High: 2, Certain: 3 };
  const w = 760, h = 430, l = 120, t = 80, cw = 150, ch = 90;
  let s = "";
  const shade = (i, j) => { const sc = i + j; return sc >= 4 ? "#F3C9BF" : sc >= 2 ? "#FBE6BD" : "#CFEAE6"; };
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) s += `<rect x="${l + i * cw}" y="${t + (2 - j) * ch}" width="${cw}" height="${ch}" fill="${shade(i, j)}" stroke="#fff" stroke-width="2"/>`;
  ["Low", "Medium", "High", "Certain"].forEach((n, i) => { s += T(l + i * cw + cw / 2, t + 3 * ch + 20, n, { anchor: "middle" }); if (i < 3) s += T(l - 10, t + (2 - i) * ch + ch / 2 + 4, n, { anchor: "end" }); });
  s += T(l + 2 * cw, t + 3 * ch + 44, "Likelihood", { anchor: "middle", bold: true }) + `<text transform="translate(26 ${t + 1.5 * ch}) rotate(-90)" font-size="12" font-weight="700" text-anchor="middle">Impact</text>`;
  const cell = {};
  rows.forEach((r, k) => { const key = `${lv[r[2]]},${lv[r[3]]}`; (cell[key] ??= []).push(k + 1); });
  Object.entries(cell).forEach(([key, ids]) => {
    const [i, j] = key.split(",").map(Number);
    ids.forEach((id, n) => { const x = l + i * cw + 30 + (n % 3) * 44, y = t + (2 - j) * ch + 30 + Math.floor(n / 3) * 40; s += `<circle cx="${x}" cy="${y}" r="16" fill="${C.navy}"/>` + T(x, y + 5, `R${id}`, { anchor: "middle", fill: "#fff", bold: true }); });
  });
  charts["chart-risks"] = wrap(w, h, "Risk matrix", rows.map((r, k) => `R${k + 1}`).join(" ") + ": numbered in the order of the risk register", s);
  charts["_riskkey"] = rows.map((r, k) => `R${k + 1} ${r[0]}`);
}

// ---- render ----
const cache = path.join(process.env.HOME, ".cache", "ms-playwright");
const found = existsSync(cache) ? readdirSync(cache).filter((d) => d.startsWith("chromium-")).sort().reverse().map((d) => path.join(cache, d, "chrome-linux", "chrome")).find(existsSync) : undefined;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? found });
const page = await browser.newPage({ deviceScaleFactor: 2 });
for (const [name, svg] of Object.entries(charts)) {
  if (name.startsWith("_")) continue;
  await page.setContent(`<html><body style="margin:0;background:#fff">${svg}</body></html>`);
  await page.locator("svg").screenshot({ path: path.join(root, "figures", name + ".png") });
  console.log("wrote", name);
}
await browser.close();
