// Captures the thesis screenshots from the running system and measures request times.
// The backend and the frontend must be running on a database made only of the SYN-#### demo
// fixtures (db/fixtures/test), never on real student data: the repository is public and the
// figures are committed. Run:
//   APP_URL=http://localhost:5173 API_URL=http://localhost:3000/api SHOTS_PASSWORD=... \
//   STUDENT_ID=<university id> node capture-screenshots.mjs
// Writes PNGs to ../figures and the timings to ../figures/timings.json.
import { chromium } from "playwright-core";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "..", "figures");
mkdirSync(out, { recursive: true });
const APP = process.env.APP_URL ?? "http://localhost:5173";
const API = process.env.API_URL ?? "http://localhost:3000/api";
const PASSWORD = process.env.SHOTS_PASSWORD;
const STUDENT_ID = process.env.STUDENT_ID;
if (!PASSWORD || !STUDENT_ID) throw new Error("Set SHOTS_PASSWORD and STUDENT_ID");

// ---------- API helpers ----------
async function post(pathname, body, cookie) {
  const res = await fetch(API + pathname, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });
  return { res, json: await res.json().catch(() => null) };
}
const cookieOf = (res) => (res.headers.get("set-cookie") ?? "").split(";")[0];
async function login(username) {
  const { res } = await post("/auth/login", { username, password: PASSWORD });
  if (!res.ok) throw new Error(`login ${username} ${res.status}`);
  return cookieOf(res);
}
const get = (p, cookie) => fetch(API + p, { headers: { Cookie: cookie } }).then((r) => r.json());
async function put(p, body, cookie) {
  const res = await fetch(API + p, { method: "PUT", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body) });
  return { res, json: await res.json().catch(() => null) };
}

const coord = await login("shots_coord");
const adv = await login("shots_adv");
const admin = await login("shots_admin");
const student = cookieOf((await post("/auth/student-login", { university_id: STUDENT_ID })).res);

// ---------- prepare data: a run and a decision ----------
const terms = (await get("/coordinator/terms", coord)).items;
const fall = terms.find((t) => t.academic_year === 2026 && t.term_type === "fall");
const summer = terms.find((t) => t.academic_year === 2026 && t.term_type === "summer");
await put("/coordinator/planning-term", { term_id: fall.id }, coord);
const timings = { forecast_run_ms: [], reads_ms: {} };
let run;
for (let i = 0; i < 3; i++) {
  const t0 = performance.now();
  const r = await post("/forecast-runs", { targetTermId: fall.id, informationCutoffTermId: summer.id }, coord);
  timings.forecast_run_ms.push(Math.round(performance.now() - t0));
  run = r.json;
}
const runId = run.forecast_run_id;
const rows = (await get(`/forecast-runs/${runId}/courses?page_size=100`, coord)).items;
const target = rows.find((r) => (r.course?.code ?? r.course_code) === "CSCI 311") ?? rows[0];
const courseId = target.course_id ?? target.course?.id;
await put("/offering-decisions", {
  course_id: courseId,
  academic_term_id: fall.id,
  lecture_open: Number(target.implied_lecture_sections) > 0 ? true : null,
  tutorial_open: Number(target.implied_tutorial_sections) > 0 ? true : null,
  lab_open: Number(target.implied_lab_sections) > 0 ? true : null,
  decision_notes: "Open as forecast.",
}, coord);

// ---------- timings: read endpoints, 25 calls each ----------
async function time(name, p, cookie, n = 25) {
  const ms = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    const res = await fetch(API + p, { headers: { Cookie: cookie } });
    await res.arrayBuffer();
    ms.push(performance.now() - t0);
  }
  ms.sort((a, b) => a - b);
  timings.reads_ms[name] = { n, p50: Math.round(ms[Math.floor(n * 0.5)]), p95: Math.round(ms[Math.floor(n * 0.95)]) };
}
await time("GET /forecast-runs/:id/courses (100 rows)", `/forecast-runs/${runId}/courses?page_size=100`, coord);
await time("GET /coordinator/terms", "/coordinator/terms", coord);
await time("GET /student/my-courses", `/student/my-courses?academic_term_id=${fall.id}`, student);
await time("GET /student/expected-offerings", `/student/expected-offerings?academic_term_id=${fall.id}`, student);
await time("GET /advisor/students", "/advisor/students", adv);
await time("GET /admin/imports", "/admin/imports", admin);
writeFileSync(path.join(out, "timings.json"), JSON.stringify(timings, null, 2));

// ---------- screenshots ----------
const cache = path.join(process.env.HOME, ".cache", "ms-playwright");
const exe =
  process.env.CHROME_PATH ??
  readdirSync(cache).filter((d) => d.startsWith("chromium-")).sort().reverse().map((d) => path.join(cache, d, "chrome-linux", "chrome")).find(existsSync);
const browser = await chromium.launch({ executablePath: exe });

async function shot(name, url, cookie, { language = "en", theme = "light", wait = 1200, selector } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.5 });
  if (cookie) {
    const [n, ...v] = cookie.split("=");
    await ctx.addCookies([{ name: n, value: v.join("="), domain: "localhost", path: "/" }]);
  }
  await ctx.addInitScript(([l, t]) => {
    localStorage.setItem("language", l);
    localStorage.setItem("theme", t);
  }, [language, theme]);
  const page = await ctx.newPage();
  await page.goto(APP + url, { waitUntil: "networkidle" });
  if (selector) await page.waitForSelector(selector, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(wait);
  await page.screenshot({ path: path.join(out, `shot-${name}.png`) });
  await ctx.close();
  console.log("ok  ", name);
}

await shot("landing", "/", null);
await shot("login", "/login", null);
await shot("student-dashboard", "/student", student);
await shot("student-offerings", "/student/expected-offerings", student);
await shot("coordinator-runs", "/coordinator/forecast-runs", coord);
await shot("coordinator-run-details", `/coordinator/forecast-runs/${runId}`, coord, { wait: 2500 });
await shot("coordinator-decisions", "/coordinator/decisions", coord, { wait: 2000 });
await shot("advisor-students", "/advisor/students", adv);
await shot("admin-imports", "/admin/imports", admin, { wait: 2000 });
await shot("coordinator-arabic-dark", `/coordinator/forecast-runs/${runId}`, coord, { language: "ar", theme: "dark", wait: 2500 });
await browser.close();
console.log(JSON.stringify(timings, null, 1));
