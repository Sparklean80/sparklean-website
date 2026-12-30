/**
 * Builds the server-side allowlist for guided quote answers from js/serviceFlows.js.
 * Run: node scripts/generate-quote-schema.mjs
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SCHEMA_PATH = path.join(root, "netlify/functions/lib/quote-schema.mjs");

export function buildQuoteSchema() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, "js/serviceFlows.js"), "utf8"), { window });
  const { flows, categoryLabel } = window.SparkleanQuoteFlows;
  const field = (q) =>
    q.type === "select"
      ? { type: "select", options: q.options.map((o) => o.value) }
      : { type: q.type, max: q.maxLength || (q.type === "textarea" ? 2000 : 200) };
  const fields = (list) => Object.fromEntries(list.map((q) => [q.id, field(q)]));

  const universal = fields(flows.universal);
  const categories = {};
  for (const cat of universal.serviceCategory.options) {
    categories[cat] = { label: categoryLabel(cat), fields: fields(flows[cat] || []) };
  }
  delete universal.serviceCategory;
  categories.innerCircle = { label: categoryLabel("innerCircle"), fields: fields(flows.innerCircleMembership) };
  categories.referral = { label: categoryLabel("referral"), fields: fields(flows.referralIntro) };
  return { universal, categories };
}

export function renderQuoteSchema() {
  return (
    "// AUTO-GENERATED from js/serviceFlows.js. Run: node scripts/generate-quote-schema.mjs\n" +
    `export const QUOTE_SCHEMA = ${JSON.stringify(buildQuoteSchema(), null, 1)};\n`
  );
}

export const LABELS_PATH = path.join(root, "netlify/functions/lib/quote-labels.mjs");

/** The wording visitors saw, so Office shows "Under 2,500" and not "lt2500". */
export function renderQuoteLabels() {
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, "js/serviceFlows.js"), "utf8"), { window });
  const { flows } = window.SparkleanQuoteFlows;
  const names = { innerCircleMembership: "innerCircle", referralIntro: "referral" };
  const labels = {};
  for (const [flow, list] of Object.entries(flows)) {
    if (flow === "universal") continue;
    labels[names[flow] || flow] = Object.fromEntries(
      list.map((q) => [q.id, { label: q.label, ...(q.options ? { options: Object.fromEntries(q.options.map((o) => [o.value, o.label])) } : {}) }])
    );
  }
  return (
    "// AUTO-GENERATED from js/serviceFlows.js. Run: node scripts/generate-quote-schema.mjs\n" +
    `export const QUOTE_LABELS = ${JSON.stringify(labels, null, 1)};\n`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(SCHEMA_PATH, renderQuoteSchema());
  fs.writeFileSync(LABELS_PATH, renderQuoteLabels());
  console.log("Wrote netlify/functions/lib/quote-schema.mjs and quote-labels.mjs");
}
