// Renders every docs/thesis/diagrams/*.mmd to docs/thesis/figures/<name>.png (Mermaid in headless Chromium).
import { chromium } from "playwright-core";
import { readdirSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, "..", "diagrams");
const out = path.join(here, "..", "figures");
mkdirSync(out, { recursive: true });
const mermaidJs = path.join(here, "node_modules", "mermaid", "dist", "mermaid.min.js");
const only = process.argv[2];
const files = readdirSync(dir).filter((f) => f.endsWith(".mmd") && (!only || f.startsWith(only)));
// Use the Chromium that is installed (any version), or CHROME_PATH.
const cache = path.join(process.env.HOME, ".cache", "ms-playwright");
const found = existsSync(cache)
  ? readdirSync(cache).filter((d) => d.startsWith("chromium-")).sort().reverse().map((d) => path.join(cache, d, "chrome-linux", "chrome")).find(existsSync)
  : undefined;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? found });
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1400, height: 900 } });
await page.setContent(`<html><body style="margin:0;background:#fff"><div id="host" style="display:inline-block;padding:16px;background:#fff"></div></body></html>`);
await page.addScriptTag({ path: mermaidJs });
await page.evaluate(() =>
  window.mermaid.initialize({
    startOnLoad: false,
    theme: "neutral",
    securityLevel: "loose",
    fontFamily: "Arial, Helvetica, sans-serif",
    flowchart: { htmlLabels: true, useMaxWidth: false },
    sequence: { useMaxWidth: false },
    er: { useMaxWidth: false },
  }),
);
for (const f of files) {
  const code = readFileSync(path.join(dir, f), "utf8");
  const name = f.replace(/\.mmd$/, "");
  try {
    await page.evaluate(async ({ code, name }) => {
      const { svg } = await window.mermaid.render("g" + name.replace(/\W/g, ""), code);
      document.getElementById("host").innerHTML = svg;
    }, { code, name });
    const el = await page.$("#host");
    await el.screenshot({ path: path.join(out, name + ".png") });
    console.log("ok  ", name);
  } catch (err) {
    console.log("FAIL", name, String(err).slice(0, 300));
    process.exitCode = 1;
  }
}
await browser.close();
