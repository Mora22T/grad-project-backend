// Builds a Word document from the Markdown files listed in a config JSON.
//   node build-docx.mjs <config.json> [--check]
// --check only validates (citations, figure and table references) and writes nothing.
//
// Markdown subset: # / ## / ### headings, paragraphs, "- " and "1. " lists, ``` code blocks,
// pipe tables, figures, **bold**, *italic*, `code`.
//   Table:   a line "Table: {tbl:key} Caption text" directly above a pipe table
//   Figure:  ![{fig:key} Caption text](figures/name.png)
//   Text:    {fig:key} and {tbl:key} become "Figure 3.1" / "Table 3.2"; [@key] and [@a; @b]
//            become IEEE numbers in order of first citation.
// The numbers follow the chapter ("Chapter 3: ..." gives 3.x, "Appendix B: ..." gives B.x).
// The build fails if a citation, figure or table is missing or unused (thesis notes, §3, §5, §6).
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageNumber,
  Paragraph,
  ShadingType,
  SimpleField,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";

const configPath = path.resolve(process.argv[2] ?? "");
const checkOnly = process.argv.includes("--check");
const partial = process.argv.includes("--partial"); // while drafting: unused references, figures and tables are not errors
const cfg = JSON.parse(readFileSync(configPath, "utf8"));
const base = path.dirname(configPath);
const modern = cfg.theme === "modern";
const FONT = cfg.font ?? (modern ? "Calibri" : "Times New Roman");
const ACCENT = "1F3A6E";
const HEAD_COLOR = modern ? ACCENT : "000000";
const errors = [];
const subset = Boolean(cfg.subset); // a document made of some chapters of the thesis

// ---------- 1. read and split into blocks ----------
function readBlocks(file) {
  const lines = readFileSync(path.join(base, file), "utf8").replace(/\r/g, "").split("\n");
  const blocks = [];
  let para = [];
  const flush = () => {
    if (para.length) blocks.push({ type: "p", text: para.join(" ").trim() });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^```/.test(line)) {
      flush();
      const code = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]);
      blocks.push({ type: "code", lines: code });
    } else if (/^#{1,3} /.test(line)) {
      flush();
      const level = line.match(/^#+/)[0].length;
      blocks.push({ type: "h", level, text: line.replace(/^#+ /, "").trim() });
    } else if (/^Table: /.test(line)) {
      flush();
      const caption = line.replace(/^Table: /, "").trim();
      const rows = [];
      i++;
      while (i < lines.length && lines[i].trim() === "") i++; // a blank line may follow the caption
      while (i < lines.length && /^\|/.test(lines[i])) {
        if (!/^\|[\s:|-]+\|?\s*$/.test(lines[i]))
          rows.push(lines[i].replace(/^\||\|\s*$/g, "").split("|").map((c) => c.trim()));
        i++;
      }
      i--;
      if (!rows.length) errors.push(`${file}: no table rows after the caption: ${caption}`);
      blocks.push({ type: "table", caption, rows });
    } else if (/^!\[.*\]\(.*\)\s*$/.test(line)) {
      flush();
      const m = line.match(/^!\[(.*)\]\((.*)\)\s*$/);
      blocks.push({ type: "fig", caption: m[1].trim(), src: m[2].trim() });
    } else if (/^\s*- /.test(line)) {
      flush();
      blocks.push({ type: "li", text: line.replace(/^\s*- /, "").trim(), ordered: false });
    } else if (/^\d+\. /.test(line)) {
      flush();
      blocks.push({ type: "li", text: line.replace(/^\d+\. /, "").trim(), ordered: true, n: Number(line.match(/^\d+/)[0]) });
    } else if (line.trim() === "") {
      flush();
    } else if (/^\s{2,}\S/.test(line) && blocks.at(-1)?.type === "li" && para.length === 0) {
      blocks.at(-1).text += " " + line.trim(); // continuation of a list item
    } else {
      para.push(line.trim());
    }
  }
  flush();
  return blocks;
}

const sections = {};
for (const group of ["frontMatter", "chapters", "appendices"]) {
  sections[group] = (cfg[group] ?? []).map((f) => {
    const blocks = readBlocks(f);
    if (cfg.retitle?.[f]) blocks.find((b) => b.type === "h" && b.level === 1).text = cfg.retitle[f];
    return { file: f, blocks };
  });
}

// ---------- 2. numbering and references ----------
const prefixOf = (h) => (h.match(/^Chapter (\d+)/) ? h.match(/^Chapter (\d+)/)[1] : h.match(/^Appendix ([A-Z])/) ? h.match(/^Appendix ([A-Z])/)[1] : null);
const figs = new Map();
const tbls = new Map();
const cites = [];
const allText = [];
for (const group of ["frontMatter", "chapters", "appendices"]) {
  for (const { file, blocks } of sections[group]) {
    let prefix = null;
    let nf = 0;
    let nt = 0;
    for (const b of blocks) {
      if (b.type === "h" && b.level === 1) {
        prefix = prefixOf(b.text);
        nf = 0;
        nt = 0;
      }
      b.prefix = prefix;
      if (b.type === "fig") {
        const key = b.caption.match(/^\{fig:([\w-]+)\}\s*/)?.[1];
        if (!key) errors.push(`${file}: figure without {fig:key}: ${b.caption}`);
        if (!prefix) errors.push(`${file}: figure outside a chapter or appendix: ${key}`);
        b.num = `${prefix}.${++nf}`;
        b.key = key;
        b.caption = b.caption.replace(/^\{fig:[\w-]+\}\s*/, "");
        if (figs.has(key)) errors.push(`duplicate figure key ${key}`);
        figs.set(key, { num: b.num, used: false, file });
      } else if (b.type === "table") {
        const key = b.caption.match(/^\{tbl:([\w-]+)\}\s*/)?.[1];
        if (!key) errors.push(`${file}: table without {tbl:key}: ${b.caption}`);
        if (!prefix) errors.push(`${file}: table outside a chapter or appendix: ${key}`);
        b.num = `${prefix}.${++nt}`;
        b.key = key;
        b.caption = b.caption.replace(/^\{tbl:[\w-]+\}\s*/, "");
        if (tbls.has(key)) errors.push(`duplicate table key ${key}`);
        tbls.set(key, { num: b.num, used: false, file });
      }
      const texts = b.type === "table" ? b.rows.flat() : b.type === "code" ? [] : [b.text ?? ""];
      for (const t of texts) {
        allText.push(t);
        for (const m of t.matchAll(/\[@([^\]]+)\]/g))
          for (const k of m[1].split(";").map((s) => s.trim().replace(/^@/, ""))) if (!cites.includes(k)) cites.push(k);
      }
    }
  }
}
const refs = cfg.references ? JSON.parse(readFileSync(path.join(base, cfg.references), "utf8")) : {};
for (const k of cites) if (!refs[k]) errors.push(`cited but not in the reference list: ${k}`);
for (const k of Object.keys(refs)) if (!partial && !subset && !cites.includes(k)) errors.push(`reference never cited in the text: ${k}`);
const citeNo = (k) => cites.indexOf(k) + 1;

function resolve(text) {
  return text
    .replace(/\{fig:([\w-]+)\}/g, (_, k) => {
      if (!figs.has(k) && cfg.knownFigures?.[k]) return `Figure ${cfg.knownFigures[k]}`;
      if (!figs.has(k)) { errors.push(`unknown figure reference ${k}`); return "Figure ?"; }
      figs.get(k).used = true;
      return `Figure ${figs.get(k).num}`;
    })
    .replace(/\{tbl:([\w-]+)\}/g, (_, k) => {
      if (!tbls.has(k) && cfg.knownTables?.[k]) return `Table ${cfg.knownTables[k]}`;
      if (!tbls.has(k)) { errors.push(`unknown table reference ${k}`); return "Table ?"; }
      tbls.get(k).used = true;
      return `Table ${tbls.get(k).num}`;
    })
    .replace(/\[@([^\]]+)\]/g, (_, ks) =>
      ks.split(";").map((k) => `[${citeNo(k.trim().replace(/^@/, ""))}]`).join(", "),
    );
}
// Resolve every block's text once so references are marked as used before validation.
for (const group of ["frontMatter", "chapters", "appendices"])
  for (const { blocks } of sections[group])
    for (const b of blocks) {
      if (b.text !== undefined) b.text = resolve(b.text);
      if (b.type === "table") b.rows = b.rows.map((r) => r.map(resolve));
    }
for (const [k, v] of figs) if (!partial && !subset && !v.used) errors.push(`figure never referenced in the text: ${k} (${v.file})`);
for (const [k, v] of tbls) if (!partial && !subset && !v.used) errors.push(`table never referenced in the text: ${k} (${v.file})`);

const words = allText.join(" ").split(/\s+/).filter(Boolean).length;
console.log(`${figs.size} figures, ${tbls.size} tables, ${cites.length} citations, about ${words} words`);
if (errors.length) {
  console.error("\nBUILD CHECK FAILED:\n- " + [...new Set(errors)].join("\n- "));
  process.exit(1);
}
if (process.argv.includes("--list")) {
  console.log(JSON.stringify({ figures: Object.fromEntries([...figs].map(([k, v]) => [k, v.num])), tables: Object.fromEntries([...tbls].map(([k, v]) => [k, v.num])) }));
}
if (checkOnly) {
  console.log("check ok");
  process.exit(0);
}

// ---------- 3. render to docx ----------
const SIZE = (cfg.fontSizePt ?? (modern ? 11 : 12)) * 2;
function runs(text, extra = {}) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/).filter((s) => s !== "").map((part) => {
    if (/^\*\*[^*]+\*\*$/.test(part)) return new TextRun({ text: part.slice(2, -2), bold: true, font: FONT, size: SIZE, ...extra });
    if (/^\*[^*]+\*$/.test(part)) return new TextRun({ text: part.slice(1, -1), italics: true, font: FONT, size: SIZE, ...extra });
    if (/^`[^`]+`$/.test(part)) return new TextRun({ text: part.slice(1, -1), font: "Courier New", size: SIZE - 2, ...extra });
    return new TextRun({ text: part, font: FONT, size: SIZE, ...extra });
  });
}
const body = (text, opts = {}) =>
  new Paragraph({ children: runs(text), alignment: modern ? AlignmentType.LEFT : AlignmentType.JUSTIFIED, spacing: { after: modern ? 140 : 120, line: modern ? 312 : 300 }, ...opts });

function pngSize(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG");
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
function caption(label, num, text) {
  return new Paragraph({
    style: "Caption",
    alignment: AlignmentType.CENTER,
    keepNext: label === "Table",
    spacing: { before: label === "Table" ? 200 : 80, after: label === "Table" ? 80 : 240 },
    children: [
      new TextRun({ text: `${label} ${num.split(".")[0]}.`, bold: true, font: FONT, size: SIZE - 2 }),
      new SimpleField(`SEQ ${label} \\* ARABIC \\s 1`, num.split(".")[1]),
      new TextRun({ text: `: ${text}`, font: FONT, size: SIZE - 2, bold: true }),
    ],
  });
}

function render(blocks) {
  const out = [];
  let firstH1 = true;
  for (const b of blocks) {
    if (b.type === "h") {
      out.push(
        new Paragraph({
          heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][b.level - 1],
          pageBreakBefore: b.level === 1 && b.pageBreak !== false,
          keepNext: true,
          children: [new TextRun({ text: b.text, font: FONT })],
          ...(modern && b.level === 1 ? { border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: ACCENT, space: 4 } } } : {}),
        }),
      );
    } else if (b.type === "p") out.push(body(b.text));
    else if (b.type === "li") {
      out.push(
        new Paragraph({
          children: runs((b.ordered ? `${b.n}. ` : "• ") + b.text),
          indent: { left: 540, hanging: 270 },
          alignment: AlignmentType.LEFT,
          spacing: { after: 60, line: 288 },
        }),
      );
    } else if (b.type === "code") {
      for (const l of b.lines)
        out.push(
          new Paragraph({
            children: [new TextRun({ text: l || " ", font: "Courier New", size: 18 })],
            shading: { type: ShadingType.CLEAR, fill: "F2F2F2" },
            indent: { left: 360 },
            spacing: { after: 0 },
          }),
        );
      out.push(new Paragraph({ children: [], spacing: { after: 120 } }));
    } else if (b.type === "table") {
      out.push(caption("Table", b.num, b.caption));
      const cols = b.rows[0].length;
      const border = { style: BorderStyle.SINGLE, size: 4, color: modern ? "C9D1DC" : "808080" };
      const borders = { top: border, bottom: border, left: border, right: border };
      out.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: b.rows.map(
            (r, ri) =>
              new TableRow({
                tableHeader: ri === 0,
                cantSplit: true,
                children: Array.from({ length: cols }, (_, ci) =>
                  new TableCell({
                    borders,
                    margins: { top: 40, bottom: 40, left: 80, right: 80 },
                    shading: ri === 0 ? { type: ShadingType.CLEAR, fill: modern ? ACCENT : "D9E2F3" } : modern && ri % 2 === 0 ? { type: ShadingType.CLEAR, fill: "F3F6FA" } : undefined,
                    children: [
                      new Paragraph({
                        children: runs(r[ci] ?? "", { size: modern ? 19 : 20, bold: ri === 0, ...(modern && ri === 0 ? { color: "FFFFFF" } : {}) }),
                        alignment: AlignmentType.LEFT,
                      }),
                    ],
                  }),
                ),
              }),
          ),
        }),
      );
      out.push(new Paragraph({ children: [], spacing: { after: 160 } }));
    } else if (b.type === "fig") {
      const file = path.join(base, b.src);
      if (!existsSync(file)) throw new Error(`missing image ${b.src}`);
      const data = readFileSync(file);
      const { w, h } = pngSize(data);
      const scale = Math.min(1, 600 / w, 700 / h);
      out.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          keepNext: true,
          spacing: { before: 160, after: 40 },
          children: [new ImageRun({ type: "png", data, transformation: { width: Math.round(w * scale), height: Math.round(h * scale) } })],
        }),
      );
      out.push(caption("Figure", b.num, b.caption));
    }
  }
  return out;
}

const children = [];
const centered = (text, o = {}) =>
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: o.after ?? 120 },
    children: [new TextRun({ text, font: FONT, size: (o.size ?? 12) * 2, bold: o.bold })],
  });
let coverChildren = null;
if (cfg.titlePage && modern) {
  const t = cfg.titlePage;
  const nb = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const none = { top: nb, bottom: nb, left: nb, right: nb };
  const line = (text, o = {}) =>
    new Paragraph({ alignment: AlignmentType.LEFT, spacing: { before: o.before ?? 0, after: o.after ?? 80 }, children: [new TextRun({ text, font: FONT, size: (o.size ?? 12) * 2, bold: o.bold, color: o.color ?? "FFFFFF" })] });
  const band = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [new TableRow({ children: [new TableCell({
      borders: none, shading: { type: ShadingType.CLEAR, fill: ACCENT }, margins: { top: 500, bottom: 500, left: 500, right: 500 },
      children: [
        line((t.header ?? [])[0] ?? "", { size: 13, bold: true, after: 40 }),
        line((t.header ?? []).slice(1).join("  |  "), { size: 10, color: "C9D6EE", after: 700 }),
        line("ACOPS", { size: 40, bold: true, after: 60 }),
        line(cfg.title.replace(/^ACOPS:\s*/, ""), { size: 20, bold: true, after: 200 }),
        ...(cfg.subtitle ? [line(cfg.subtitle, { size: 13, color: "C9D6EE", after: 0 })] : []),
      ] })] })],
  });
  const dark = (text, o = {}) => line(text, { color: o.color ?? "1B2430", ...o });
  coverChildren = [
    band,
    dark(" ", { after: 360 }),
    dark("Submitted by", { bold: true, size: 11, color: ACCENT, after: 60 }),
    ...(t.authors ?? []).map((a) => dark(a, { size: 12, after: 30 })),
    dark(" ", { after: 200 }),
    dark("Supervised by", { bold: true, size: 11, color: ACCENT, after: 60 }),
    ...(t.supervisors ?? []).map((a) => dark(a, { size: 12, after: 30 })),
    dark(" ", { after: 200 }),
    ...(t.statement ?? []).map((a) => dark(a, { size: 11, color: "5B6675", after: 30 })),
    dark(" ", { after: 200 }),
    dark((t.footer ?? []).join("  |  "), { bold: true, size: 11, color: ACCENT, after: 0 }),
  ];
} else if (cfg.titlePage) {
  const t = cfg.titlePage;
  for (const line of t.header ?? []) children.push(centered(line, { size: 14, bold: true, after: 60 }));
  children.push(centered(" ", { after: 600 }));
  children.push(centered(cfg.title, { size: 22, bold: true, after: 240 }));
  if (cfg.subtitle) children.push(centered(cfg.subtitle, { size: 14, after: 600 }));
  for (const line of t.statement ?? []) children.push(centered(line, { size: 12, after: 60 }));
  children.push(centered(" ", { after: 360 }));
  children.push(centered("Submitted by", { bold: true, after: 80 }));
  for (const line of t.authors ?? []) children.push(centered(line, { after: 40 }));
  children.push(centered(" ", { after: 240 }));
  children.push(centered("Supervised by", { bold: true, after: 80 }));
  for (const line of t.supervisors ?? []) children.push(centered(line, { after: 40 }));
  children.push(centered(" ", { after: 480 }));
  for (const line of t.footer ?? []) children.push(centered(line, { bold: true, after: 40 }));
}
const fm = sections.frontMatter;
fm.forEach(({ blocks }, i) => {
  const rendered = render(blocks.map((b, j) => (b.type === "h" && b.level === 1 ? { ...b, pageBreak: true } : b)));
  children.push(...rendered);
});
if (cfg.toc !== false) {
  const lead = (text) =>
    new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun({ text, font: FONT })] });
  children.push(lead("Table of Contents"));
  children.push(new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-3" }));
  if (figs.size) {
    children.push(lead("List of Figures"));
    children.push(new TableOfContents("List of Figures", { hyperlink: true, captionLabelIncludingNumbers: "Figure" }));
  }
  if (tbls.size) {
    children.push(lead("List of Tables"));
    children.push(new TableOfContents("List of Tables", { hyperlink: true, captionLabelIncludingNumbers: "Table" }));
  }
}
for (const { blocks } of sections.chapters) children.push(...render(blocks));
if (cites.length) {
  children.push(
    new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun({ text: "References", font: FONT })] }),
  );
  cites.forEach((k, i) =>
    children.push(
      new Paragraph({
        children: runs(`[${i + 1}] ${refs[k]}`, { size: SIZE - 2 }),
        indent: { left: 540, hanging: 540 },
        spacing: { after: 100 },
        alignment: AlignmentType.LEFT,
      }),
    ),
  );
}
for (const { blocks } of sections.appendices) children.push(...render(blocks));

const style = (id, name, size, before, after) => ({
  id, name, basedOn: "Normal", next: "Normal", quickFormat: true,
  run: { font: FONT, size: size * 2, bold: true, color: HEAD_COLOR },
  paragraph: { spacing: { before, after } },
});
const doc = new Document({
  creator: cfg.creator ?? "Project team",
  title: cfg.title,
  features: { updateFields: true },
  styles: {
    default: { document: { run: { font: FONT, size: SIZE } } },
    paragraphStyles: [
      style("Heading1", "Heading 1", modern ? 20 : 18, 240, 240),
      style("Heading2", "Heading 2", 14, 240, 120),
      style("Heading3", "Heading 3", 12, 200, 100),
      { id: "Caption", name: "Caption", basedOn: "Normal", next: "Normal", run: { font: FONT, size: SIZE - 2, bold: true } },
    ],
  },
  sections: [
    ...(coverChildren ? [{ properties: { page: { margin: { top: 1000, bottom: 1000, left: 1000, right: 1000 } } }, children: coverChildren }] : []),
    {
      properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } },
      headers: modern ? { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: "C9D1DC", space: 4 } }, children: [new TextRun({ text: "ACOPS | Complete Project Document", font: FONT, size: 18, color: "5B6675" })] })] }) } : undefined,
      footers: {
        default: new Footer({
          children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 20, color: modern ? "5B6675" : undefined })] })],
        }),
      },
      children,
    },
  ],
});
const outFile = path.resolve(base, cfg.output);
mkdirSync(path.dirname(outFile), { recursive: true });
writeFileSync(outFile, await Packer.toBuffer(doc));
console.log("wrote", outFile);
