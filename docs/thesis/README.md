# Thesis and deliverables (sources and tools)

The thesis and the other project documents are written as Markdown here and built into Word files. The Word files are not committed; they are built into a `deliverables` folder next to the two repositories.

## Contents

| Folder or file | What it holds |
|---|---|
| `chapters/` | The six thesis chapters |
| `front/` | Abstract, acknowledgment and abbreviations |
| `appendices/` | Appendices A to H (plan, weekly logs, risks and ethics, extra diagrams, API, test cases, manual, installation) |
| `standalone/` | The project charter and the scope-change record |
| `diagrams/` | Mermaid sources of the diagrams |
| `figures/` | Rendered diagrams, screenshots of the running system, and `timings.json` |
| `references.json` | The reference list (IEEE style); every entry was checked against its source |
| `thesis.config.json`, `doc-*.config.json` | What goes into each Word file |
| `tools/` | The builders (their own `package.json`; not part of the application) |

## Build

```bash
cd tools
npm install
node render-diagrams.mjs                        # diagrams to ../figures (uses the installed Chromium)
node build-docx.mjs ../thesis.config.json --check   # fails on a missing or unused citation, figure or table
node build-docx.mjs ../thesis.config.json           # writes ../../../deliverables/ACOPS-Thesis.docx
node build-docx.mjs ../doc-manual.config.json       # other documents: doc-*.config.json
```

In the Markdown, a figure is `![{fig:key} Caption](figures/name.png)`, a table has a line `Table: {tbl:key} Caption` above it, the text refers to them as `{fig:key}` and `{tbl:key}`, and a citation is `[@key]` with the entry in `references.json`. Numbers follow the chapter (3.1, B.2) and the references are numbered by first citation. Open the Word file and accept the prompt to update fields, so that the table of contents and the lists of figures and tables fill in.

## Screenshots

`tools/capture-screenshots.mjs` captures the screens and times the main requests. Run it only against a **copy** of the database that has demo accounts, never the real one: start the back end and the front end on the copy, then run it with `APP_URL`, `API_URL`, `SHOTS_PASSWORD` and `STUDENT_ID` set.
