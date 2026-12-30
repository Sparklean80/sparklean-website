/**
 * Lead protection: Turnstile, rate limits, duplicates, validation, and the review list.
 * Run: node scripts/test-lead-spam-filter.mjs
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderQuoteSchema, SCHEMA_PATH } from "./generate-quote-schema.mjs";

process.env.SPARKLEAN_LEADS_MEMORY = "1";
process.env.BREVO_API_KEY = "test-key";
for (const k of ["OPENAI_API_KEY", "SPARKLEAN_SLACK_WEBHOOK_URL", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "SPARKLEAN_REVIEW_KEY", "SPARKLEAN_OFFICE_API_URL", "SPARKLEAN_OFFICE_LEADS_SECRET"]) delete process.env[k];
console.log = console.warn = console.error = () => {};
const out = (m) => process.stdout.write(m + "\n");

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { screenLead } = await import("../netlify/functions/lib/lead-spam-filter.mjs");
const { CONTACT_OPTIONS, CONTACT_LIMITS, validateQuote } = await import("../netlify/functions/lib/lead-validation.mjs");
const { QUOTE_SCHEMA } = await import("../netlify/functions/lib/quote-schema.mjs");
const guard = await import("../netlify/functions/lib/lead-guard.mjs");
const store = await import("../netlify/functions/lib/leads-store.mjs");
const { resetRateLimitForTests } = await import("../netlify/functions/lib/request-guard.mjs");
const contactMod = await import("../netlify/functions/contact-submit.mjs");
const quoteMod = await import("../netlify/functions/quote-submit.mjs");
const review = (await import("../netlify/functions/lead-review.mjs")).default;
const digest = (await import("../netlify/functions/lead-review-digest.mjs")).default;
const leadConfig = (await import("../netlify/functions/lead-config.mjs")).default;

// ---------- Scoring ----------
const MCA =
  "Quick note for the team at sparklean.co. We do MCA buyouts, where we pay off a business's merchant cash advances and lower the payments by up to 80%. If those daily or weekly withdrawals are squeezing your cash flow, it only takes a few minutes to see if you qualify. https://www.bizloansmca.com";
const act = (m, extra = {}) => screenLead({ text: [m], elapsedMs: 60000, ...extra }).action;

for (const m of [
  MCA,
  "We do MCA buyouts, where we pay off a business's merchant cash advances and lower the payments.",
  "Our agency offers SEO and digital marketing for cleaning companies. See www.rankfast.io",
  "We help cleaning companies get more leads every month.",
  "We provide virtual assistants for your cleaning business.",
  "We would like to acquire your business. https://buyers.example.com",
]) assert.equal(act(m), "quarantine", `should hold: ${m}`);

for (const m of [
  "",
  "Hi, I found you on your website. Looking for biweekly cleaning of a 3 bed 2 bath condo.",
  "Here is our listing: https://www.airbnb.com/rooms/123456 and photos at https://drive.google.com/drive/folders/abc",
  "Please email my assistant at jane.doe@acmebuilders.com or visit www.acmebuilders.com",
  "We're a private equity firm with a 4,000 sq ft office and need cleaning three nights a week.",
  "We are a marketing agency looking to outsource our office cleaning. Can we get a no obligation quote?",
  "I work from home for an SEO company and need the house cleaned on Fridays.",
  "We provide home watch services and manage 12 homes. Looking for a reliable cleaning partner.",
  "To whom it may concern, I hope this message finds you well. I manage an HOA clubhouse.",
  "Busco limpieza para mi casa en Naples, dos veces al mes.",
  // Single signals never decide on their own.
  "We just got an SBA loan and are opening a new office that needs cleaning.",
  "Photos: https://one.example.com and https://two.example.com",
]) assert.equal(act(m), "accept", `should pass: ${m}`);
assert.equal(act("Need a deep clean.", { elapsedMs: 500 }), "accept", "speed alone passes");
assert.equal(act(MCA, { elapsedMs: 500 }), "drop", "heavy spam plus automation is dropped");
assert.equal(act("hello", { honeypot: true }), "drop");

// ---------- Form controls match server rules ----------
assert.equal(fs.readFileSync(SCHEMA_PATH, "utf8").replace(/\r\n/g, "\n"), renderQuoteSchema(), "run node scripts/generate-quote-schema.mjs");
const html = fs.readFileSync(path.join(root, "pages/contact.html"), "utf8");
for (const [name, allowed] of Object.entries(CONTACT_OPTIONS)) {
  const sel = html.match(new RegExp(`<select[^>]*name="${name}"[\\s\\S]*?</select>`))[0];
  assert.deepEqual([...sel.matchAll(/value="([^"]+)"/g)].map((m) => m[1]), allowed, name);
}
for (const [name, max] of Object.entries(CONTACT_LIMITS)) {
  assert.match(html, new RegExp(`name="${name}"[^>]*maxlength="${max}"`), name);
}
assert.ok(html.includes('fetch("/api/contact-submit"') && html.includes(contactMod.config.path));
assert.ok(fs.readFileSync(path.join(root, "js/quote-intake.js"), "utf8").includes(quoteMod.config.path));
for (const m of [contactMod, quoteMod]) assert.ok(m.config.rateLimit.windowLimit >= 20 && m.config.rateLimit.windowSize <= 180);

const q = { fullName: "Jane Smith", phone: "(212) 555-0100", email: "jane@example.com", location: "34102", serviceCategory: "residential" };
for (const [cat, def] of Object.entries(QUOTE_SCHEMA.categories)) {
  const answers = cat === "referral" ? { serviceCategory: cat, leadSource: "referral", location: "x" } : { ...q, serviceCategory: cat };
  for (const [k, s] of Object.entries(def.fields)) {
    answers[k] = s.type === "select" ? s.options[0] : s.type === "tel" ? "+44 20 7946 0958" : s.type === "email" ? "a@b.co" : "Some detail";
  }
  assert.ok(validateQuote({ answers }).ok, `every ${cat} answer accepted`);
}
assert.ok(validateQuote({ answers: { ...q, leadSource: "paid_intake", intakeMode: "paid_minimum" }, intakePreset: "paidMinimum" }).ok);
assert.ok(!validateQuote({ answers: { ...q, serviceCategory: "seo" } }).ok);
assert.ok(!validateQuote({ answers: { ...q, bedrooms: "900" } }).ok);
assert.ok(!validateQuote({ answers: { ...q, injected: "x" } }).ok);
assert.ok(!validateQuote({ answers: { ...q, notesResidential: "x".repeat(1201) } }).ok);

// ---------- Handlers ----------
let mails = [];
let brevoDown = false;
let verify = () => ({ success: true, hostname: "www.sparklean.co", action: "contact" });
globalThis.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  if (String(url).includes("challenges.cloudflare.com")) {
    const r = verify(body);
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r));
  }
  if (brevoDown) return new Response("{}", { status: 500 });
  mails.push(body);
  return new Response('{"messageId":"m"}', { status: 201 });
};
let ipN = 0;
const freshIp = () => `10.0.${Math.floor(++ipN / 250)}.${ipN % 250}`;
const post = async (mod, body, ip = freshIp()) => {
  const res = await mod.default(
    new Request("https://www.sparklean.co" + mod.config.path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://www.sparklean.co" },
      body: JSON.stringify(body),
    }),
    { ip }
  );
  return { status: res.status, ...(await res.json()) };
};
let n = 0;
const c = (extra = {}) => ({
  fullName: "Jane Smith", phone: "2125550100", email: `jane${++n}@example.com`, propertyType: "commercial",
  serviceNeeded: "Commercial / office cleaning", cityArea: "Naples", preferredTiming: "asap", consentContact: "yes",
  message: "Need weekly office cleaning.", elapsedMs: 45000, ...extra,
});
const reset = () => { store.resetMemoryStoreForTests(); resetRateLimitForTests(); mails = []; };

// Validation
for (const bad of [{ cityArea: "Nashville" }, { serviceNeeded: "Loans" }, { propertyType: "x" }, { preferredTiming: "x" }, { message: "x".repeat(4001) }, { phone: "123" }, { email: "nope" }, { consentContact: "" }]) {
  const r = await post(contactMod, c(bad));
  assert.equal(r.status, 400);
  assert.equal(r.code, "INVALID_FIELD");
}
assert.equal(mails.length, 0);

// Trap field
let r = await post(contactMod, c({ "bot-field": "x" }));
assert.ok(r.ok && !r.leadId && mails.length === 0);

// Duplicates
const one = c();
r = await post(contactMod, one);
assert.ok(r.leadId && r.reportToken);
const lost = await post(contactMod, { ...one, elapsedMs: 50000, idempotencyKey: "different-key-1" });
assert.equal(lost.leadId, r.leadId, "retry reuses the lead");
assert.ok(lost.reportToken, "lost first response can still record one conversion");
await store.applyConversionReport({ leadId: r.leadId, reportToken: lost.reportToken, status: "BROWSER_SENT" });
const dup = await post(contactMod, { ...one, message: one.message.toUpperCase() });
assert.ok(dup.ok && dup.accepted && dup.leadId === r.leadId && !dup.reportToken, "no second conversion");
assert.equal(mails.length, 1);

// Retry after an email failure
reset();
brevoDown = true;
assert.equal((await post(quoteMod, { answers: q })).status, 500);
brevoDown = false;
r = await post(quoteMod, { answers: q, submittedAt: "2020-01-01" });
assert.ok(r.ok && r.reportToken, JSON.stringify(r));
assert.equal((await post(quoteMod, { answers: q })).leadId, r.leadId);
assert.equal(mails.length, 1);

// Rate limits
reset();
const ip = freshIp();
const first = c();
assert.equal((await post(contactMod, first, ip)).status, 200);
for (let i = 1; i < guard.LIMITS.ipHour; i++) assert.equal((await post(contactMod, c(), ip)).status, 200);
r = await post(contactMod, c(), ip);
assert.equal(r.status, 429);
assert.equal(r.code, "RATE_LIMITED");
assert.equal((await post(contactMod, first, ip)).status, 200, "retry of an accepted request still works");
assert.equal((await post(quoteMod, { answers: q }, ip)).status, 429, "limit is shared across endpoints");
reset();
for (let i = 0; i < guard.LIMITS.contactHour; i++) await post(contactMod, c({ email: "same@example.com", message: `m${i}` }));
assert.equal((await post(contactMod, c({ email: "same@example.com", message: "more" }))).status, 429);

// Turnstile
reset();
assert.equal((await (await leadConfig()).json()).turnstileSiteKey, "");
process.env.TURNSTILE_SITE_KEY = "site";
process.env.TURNSTILE_SECRET_KEY = "secret";
assert.equal((await (await leadConfig()).json()).turnstileSiteKey, "site");
r = await post(contactMod, c());
assert.equal(r.code, "VERIFY_RETRY");
verify = () => ({ success: false, "error-codes": ["timeout-or-duplicate"] });
assert.equal((await post(contactMod, c({ turnstileToken: "old" }))).code, "VERIFY_RETRY");
verify = () => ({ success: true, hostname: "evil.example", action: "contact" });
assert.equal((await post(contactMod, c({ turnstileToken: "t" }))).code, "VERIFY_RETRY");
verify = () => ({ success: true, hostname: "www.sparklean.co", action: "contact" });
assert.equal((await post(quoteMod, { answers: q, turnstileToken: "t" })).code, "VERIFY_RETRY", "token bound to its form");
assert.equal(mails.length, 0);
r = await post(contactMod, c({ turnstileToken: "good" }));
assert.ok(r.leadId && r.reportToken && mails.length === 1);

// Without a review key, held mail is delivered with a marker and no conversion.
r = await post(contactMod, c({ turnstileToken: "good", message: MCA, campaign: { gclid: "G1" } }));
assert.ok(r.ok && r.accepted && !r.reportToken);
assert.match(mails[1].subject, /^\[Please check\]/);

// Review list
reset();
process.env.SPARKLEAN_REVIEW_KEY = "review-key-0123456789";
const held = c({ turnstileToken: "good", message: MCA + " <script>alert(1)</script>" });
r = await post(contactMod, held);
assert.ok(r.ok && r.accepted && !r.leadId && !r.reportToken);
await post(contactMod, held);
await post(contactMod, c({ turnstileUnavailable: true, message: "My browser is old." }));
await post(contactMod, c({ turnstileToken: "good", message: MCA, elapsedMs: 300 }));
verify = () => new Error("down");
await post(quoteMod, { answers: q, turnstileToken: "t" });
assert.equal(mails.length, 0, "held mail stays out of the inbox");
let items = await guard.listHeld();
assert.equal(items.length, 3);

const call = (form, cookie = "", origin = "https://www.sparklean.co") =>
  review(new Request("https://www.sparklean.co/lead-review", form
    ? { method: "POST", headers: { cookie, origin, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: guard.reviewActionToken(cookie.replace("sl_review=", "")), ...form }).toString() }
    : { headers: { cookie } }), { ip: "9.9.9.9" });
assert.ok(!(await (await call()).text()).includes("Jane Smith"), "list is private");
assert.equal((await call({ action: "release", id: items[0].id })).status, 401);
assert.equal((await call({ action: "login", key: "wrong" })).status, 401);
assert.equal((await call(null, "sl_review=99999999999999.abcd")).status, 200);
assert.ok(!(await (await call(null, "sl_review=9999999999999.abcd")).text()).includes("Jane Smith"));
const login = await call({ action: "login", key: process.env.SPARKLEAN_REVIEW_KEY });
const cookie = login.headers.get("set-cookie").split(";")[0];
const list = await (await call(null, cookie)).text();
assert.ok(list.includes("Jane Smith") && !list.includes("<script>"));
assert.equal((await call({ action: "release", id: items[0].id }, cookie, "https://evil.example")).status, 403);

await digest();
assert.equal(mails.length, 1);
assert.ok(!mails[0].textContent.includes("Jane"), "digest has no personal details");
mails = [];

brevoDown = true;
assert.match((await call({ action: "release", id: items[0].id }, cookie)).headers.get("location"), /failed/);
brevoDown = false;
await call({ action: "release", id: items[0].id }, cookie);
await call({ action: "release", id: items[0].id }, cookie);
assert.equal(mails.length, 1, "released once");
await call({ action: "dismiss", id: items[1].id }, cookie);
assert.equal((await guard.listHeld()).length, 1);

store.setStoreClockForTests(Date.now() + guard.REVIEW_RETENTION_MS + 1000);
assert.ok((await guard.purgeExpired()) > 0);
assert.equal((await store.listGuardRecords("")).length, 0);
store.setStoreClockForTests(null);

out("All lead protection tests passed.");
