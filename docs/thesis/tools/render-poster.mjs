// Renders poster/poster.html to ../../../../deliverables/ACOPS-Poster.pdf (A3) and a PNG preview.
import { chromium } from "playwright-core";
import { existsSync, readdirSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const here = path.dirname(fileURLToPath(import.meta.url));
const html = path.join(here, "..", "poster", "poster.html");
const outDir = path.join(here, "..", "..", "..", "..", "deliverables");
mkdirSync(outDir, { recursive: true });
const cache = path.join(process.env.HOME, ".cache", "ms-playwright");
const exe = process.env.CHROME_PATH ?? readdirSync(cache).filter((d) => d.startsWith("chromium-")).sort().reverse().map((d) => path.join(cache, d, "chrome-linux", "chrome")).find(existsSync);
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1123, height: 1587 }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(html).href, { waitUntil: "networkidle" });
await page.pdf({ path: path.join(outDir, "ACOPS-Poster.pdf"), width: "297mm", height: "420mm", printBackground: true, pageRanges: "1" });
const overflow = await page.evaluate(() => document.querySelector(".page").scrollHeight - document.querySelector(".page").clientHeight);
await page.screenshot({ path: path.join(outDir, "ACOPS-Poster-preview.png"), fullPage: true });
await browser.close();
console.log("wrote ACOPS-Poster.pdf; overflow px:", overflow);
