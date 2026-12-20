import { z } from "zod";
import { importRules, rulesTemplateCsv } from "../services/rulesImport.service.js";

export const rulesImportSchema = z.strictObject({
  csv: z.string().min(1).max(14000),
  apply: z.boolean().default(false),
});

// GET /api/rules/credit-limits/template: the current rules as a CSV to edit.
export async function getRulesTemplate(_req, res) {
  res
    .type("text/csv; charset=utf-8")
    .set("Content-Disposition", 'attachment; filename="credit-limit-rules.csv"')
    .send(await rulesTemplateCsv());
}

// POST /api/rules/credit-limits/import: validate the file (apply false) or save it.
export async function postRulesImport(req, res) {
  res.json(await importRules(req, req.body.csv, req.body.apply));
}
