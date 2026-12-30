/**
 * Website → Sparklean Office lead delivery.
 * Run: node scripts/test-office-leads.mjs
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import fs from "node:fs";
import { renderQuoteLabels, LABELS_PATH } from "./generate-quote-schema.mjs";

const SECRET = "test-only-office-leads-secret-0123456789";
process.env.SPARKLEAN_LEADS_MEMORY = "1";
process.env.BREVO_API_KEY = "test-key";
for (const k of ["OPENAI_API_KEY", "SPARKLEAN_SLACK_WEBHOOK_URL", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "SPARKLEAN_REVIEW_KEY", "SPARKLEAN_OFFICE_API_URL", "SPARKLEAN_OFFICE_LEADS_SECRET", "SPARKLEAN_LEAD_TO", "SPARKLEAN_OPS_EMAIL"]) delete process.env[k];
console.log = console.warn = console.error = () => {};

const guard = await import("../netlify/functions/lib/lead-guard.mjs");
const store = await import("../netlify/functions/lib/leads-store.mjs");
const office = await import("../netlify/functions/lib/office-leads.mjs");
const { QUOTE_SCHEMA } = await import("../netlify/functions/lib/quote-schema.mjs");
const { validateQuote } = await import("../netlify/functions/lib/lead-validation.mjs");
const { resetRateLimitForTests } = await import("../netlify/functions/lib/request-guard.mjs");
const contactMod = await import("../netlify/functions/contact-submit.mjs");
const quoteMod = await import("../netlify/functions/quote-submit.mjs");
const review = (await import("../netlify/functions/lead-review.mjs")).default;
const retryMod = await import("../netlify/functions/office-leads-retry.mjs");

let events, mails, saved, attempts, officeMode, brevoDown;
globalThis.fetch = async (url, opts) => {
  if (String(url).includes("api.brevo.com")) {
    events.push("email");
    if (brevoDown === "throw") throw new TypeError("fetch failed");
    if (brevoDown) return new Response("{}", { status: 500 });
    mails.push(JSON.parse(opts.body));
    return new Response('{"messageId":"m"}', { status: 201 });
  }
  assert.equal(String(url), "https://os.example.com/api/integrations/website/leads");
  events.push("office");
  const ts = opts.headers["x-sparklean-timestamp"];
  assert.equal(opts.headers["x-sparklean-signature"], `v1=${createHmac("sha256", SECRET).update(`v1.${ts}.${opts.body}`).digest("hex")}`);
  assert.ok(!JSON.stringify(opts.headers).includes(SECRET), "secret is never sent");
  const body = JSON.parse(opts.body);
  attempts.push(body);
  if (officeMode === "down") throw new TypeError("fetch failed");
  if (typeof officeMode === "number") return new Response("{}", { status: officeMode });
  const dup = saved.has(body.external_id);
  saved.set(body.external_id, body);
  if (officeMode === "lost-reply") throw new TypeError("fetch failed");
  return new Response(JSON.stringify({ ok: true, lead_id: "abc", duplicate: dup, office_url: "https://office.example.com/leads/abc" }), { status: dup ? 200 : 201 });
};

let n = 0;
const post = async (mod, body) => {
  const res = await mod.default(
    new Request("https://www.sparklean.co" + mod.config.path, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://www.sparklean.co" },
      body: JSON.stringify(body),
    }),
    { ip: `10.1.0.${++n % 250}` }
  );
  return { status: res.status, ...(await res.json()) };
};
const contact = (extra = {}) => ({
  fullName: "Jane Smith", phone: "2395550100", email: `jane${++n}@example.com`, propertyType: "condo",
  serviceNeeded: "Deep cleaning", cityArea: "Naples", preferredTiming: "asap", consentContact: "yes",
  message: "Need a deep clean before guests arrive.", elapsedMs: 45000, ...extra,
});
const quote = (extra = {}) => ({
  answers: { fullName: "Sam Lee", phone: "2395550101", email: `sam${++n}@example.com`, location: "34102", serviceCategory: "residential", sqftBand: "lt2500", frequency: "biweekly", notesResidential: "Two dogs.", ...extra },
  sourceUrl: "https://www.sparklean.co/naples?gclid=secretclick",
  elapsedMs: 45000,
});
const reset = () => {
  store.resetMemoryStoreForTests(); resetRateLimitForTests(); store.setStoreClockForTests(null);
  events = []; mails = []; saved = new Map(); attempts = []; officeMode = "up"; brevoDown = false;
};
const queued = () => store.listGuardRecords("office:");
const later = (ms) => store.setStoreClockForTests(Date.now() + ms);

assert.equal(fs.readFileSync(LABELS_PATH, "utf8").replace(/\r\n/g, "\n"), renderQuoteLabels(), "run node scripts/generate-quote-schema.mjs");

// Off by default, and refuses plain http or a short secret.
reset();
assert.ok((await post(contactMod, contact())).ok);
assert.deepEqual(events, ["email"]);
process.env.SPARKLEAN_OFFICE_API_URL = "http://os.example.com";
process.env.SPARKLEAN_OFFICE_LEADS_SECRET = SECRET;
assert.equal(office.officeLeadsConfig(), null);
process.env.SPARKLEAN_OFFICE_API_URL = "https://os.example.com";
process.env.SPARKLEAN_OFFICE_LEADS_SECRET = "short";
assert.equal(office.officeLeadsConfig(), null);
process.env.SPARKLEAN_OFFICE_LEADS_SECRET = SECRET;

// Office first, then email. A repeat sends nothing new.
reset();
const first = contact({ consentMarketing: "yes" });
let r = await post(contactMod, first);
assert.ok(r.ok && r.reportToken);
assert.deepEqual(events, ["office", "email"]);
const lead = saved.get(r.leadId);
assert.equal(lead.service_requested, "Deep cleaning");
assert.equal(lead.property_city, "Naples");
assert.equal(lead.marketing_consent, true);
assert.deepEqual(lead.details[1], { label: "Preferred timing", value: "As soon as possible" });
assert.match(mails[0].htmlContent, /https:\/\/office\.example\.com\/leads\/abc/);
assert.match(mails[0].textContent, /saved in Sparklean Office/);
assert.equal((await queued()).length, 0);
assert.ok((await post(contactMod, first)).idempotentReplay);
assert.equal(attempts.length, 1);

// Quote and referral mapping.
reset();
r = await post(quoteMod, quote());
const q = saved.get(r.leadId);
assert.equal(q.form, "quote");
assert.equal(q.property_location, "Naples 34102");
assert.equal(q.property_postal_code, "34102");
assert.equal(q.frequency, "biweekly");
assert.equal(q.message, "Two dogs.");
assert.equal(q.source_page, "/naples");
assert.ok(q.details.some((d) => d.value === "Under 2,500"));
assert.deepEqual(events, ["office", "email"]);

const referral = (extra = {}) => ({ elapsedMs: 45000, intakePreset: "referral", answers: { serviceCategory: "referral", leadSource: "referral", fullName: "Rita Referrer", email: "rita@example.com", referredName: "Pat Prospect", referredPhone: "2395550199", referralType: "homeowner", referralPermission: "yes", referralConsent: "agree", ...extra } });
r = await post(quoteMod, referral());
const ref = saved.get(r.leadId);
assert.equal(ref.full_name, "Pat Prospect");
assert.equal(ref.email, null);
assert.equal(ref.referred_by, "Rita Referrer");
assert.deepEqual(ref.details[0], { label: "Referrer email", value: "rita@example.com" });
assert.deepEqual(ref.contact_permissions, [
  { kind: "referral_permission", granted: true, statement: "Yes — I have a relationship and permission to introduce them" },
  { kind: "referral_consent", granted: true, statement: "I agree Sparklean may use these details to introduce and follow up" },
]);
assert.equal(ref.marketing_consent, false);

// Referrals without both confirmations go nowhere, and nobody but the office inbox is emailed.
reset();
for (const bad of [{ referralPermission: "no" }, { referralConsent: "disagree" }, { referralConsent: "" }]) {
  assert.equal((await post(quoteMod, referral(bad))).status, 400);
}
assert.deepEqual(events, []);
r = await post(quoteMod, referral({ referredEmail: "pat@example.com" }));
assert.equal(saved.get(r.leadId).email, "pat@example.com");
assert.deepEqual(events, ["office", "email"]);
assert.deepEqual(mails[0].to, [{ email: "info@sparklean.co" }]);
assert.ok(!mails[0].cc && !mails[0].bcc);

// Every category fits the limits Office enforces.
for (const [cat, def] of Object.entries(QUOTE_SCHEMA.categories)) {
  const answers = { ...quote().answers, serviceCategory: cat };
  delete answers.sqftBand; delete answers.frequency; delete answers.notesResidential;
  for (const [k, s] of Object.entries(def.fields)) {
    answers[k] = s.type === "select" ? s.options[0] : s.type === "tel" ? "2395550100" : s.type === "email" ? "a@b.co" : "x".repeat(s.max);
  }
  const v = validateQuote({ answers });
  assert.ok(v.ok, cat);
  const mapped = office.quoteOfficeLead(v.value);
  assert.ok(mapped.details.length <= 60 && (mapped.message || "").length <= 8000 && (mapped.phone || mapped.email), cat);
  assert.ok(JSON.stringify(mapped).length < 60000, cat);
}

// Outage: queued, email still goes out, retry delivers once.
reset();
officeMode = "down";
r = await post(contactMod, contact());
assert.ok(r.ok);
assert.match(mails[0].textContent, /backup copy/);
assert.equal((await queued()).length, 1);
assert.equal((await office.retryOfficeLeads()).failed, 0, "waits for backoff");
later(5 * 60000);
assert.equal((await office.retryOfficeLeads()).failed, 1);
later(2 * 3600000);
await retryMod.default();
assert.equal(mails.length, 2, "one alert for a long outage");
later(4 * 3600000);
await retryMod.default();
assert.equal(mails.length, 2, "alert is not repeated");
officeMode = "up";
later(6 * 3600000);
await retryMod.default();
assert.ok(saved.has(r.leadId));
assert.equal((await queued()).length, 0);
assert.ok(attempts.every((a) => JSON.stringify(a) === JSON.stringify(attempts[0])), "retries resend the same submission");

// Lost reply: the retry reuses the same id.
reset();
officeMode = "lost-reply";
r = await post(contactMod, contact());
officeMode = "up";
later(5 * 60000);
assert.equal((await office.retryOfficeLeads()).delivered, 1);
assert.equal(saved.size, 1);

// A wrong secret keeps retrying; rejected content stops.
reset();
officeMode = 401;
await post(contactMod, contact());
assert.equal((await queued())[0].data.stopped, false);
reset();
officeMode = 422;
await post(contactMod, contact());
assert.match(mails[0].textContent, /could not be added/);
assert.equal((await queued())[0].data.stopped, true);
later(31 * 86400000);
assert.equal((await office.retryOfficeLeads()).expired, 1);

// After 30 days automatic retries end, the lead is kept, and one final email carries it.
reset();
officeMode = "down";
brevoDown = true;
r = await post(contactMod, contact());
later(31 * 86400000);
await retryMod.default();
let [kept] = await queued();
assert.ok(kept.data.expired && kept.data.stopped && kept.data.emailFailed && !kept.data.finalNoticeSent);
const tries = attempts.length;
brevoDown = false;
officeMode = "up";
later(32 * 86400000);
await retryMod.default();
await retryMod.default();
assert.equal(attempts.length, tries, "no automatic retries after 30 days");
assert.equal(mails.length, 1);
assert.match(mails[0].textContent, /Need a deep clean before guests arrive/);
assert.equal(await office.retryQueuedOfficeLead(r.leadId), "saved");
assert.ok(saved.has(r.leadId));
assert.equal((await queued()).length, 0);

// Every kind of email failure leaves retries to Office working.
for (const mode of [true, "throw", "missing"]) {
  reset();
  officeMode = "down";
  if (mode === "missing") delete process.env.BREVO_API_KEY;
  else brevoDown = mode;
  const a = await post(contactMod, contact());
  const b = await post(quoteMod, quote());
  const c = await post(quoteMod, referral());
  assert.ok([a, b, c].every((x) => x.status === 200 && x.ok), String(mode));
  assert.ok((await queued()).every((x) => x.data.emailFailed));
  later(2 * 3600000);
  assert.equal((await retryMod.default()).status, 204);
  assert.ok((await queued()).every((x) => !x.data.alerted && x.data.attempts >= 1));
  officeMode = "up";
  later(4 * 3600000);
  await retryMod.default();
  assert.ok([a, b, c].every((x) => saved.has(x.leadId)), String(mode));
  assert.equal((await queued()).length, 0);
  process.env.BREVO_API_KEY = "test-key";
}

// An alert that throws or hangs does not undo or block delivery.
reset();
officeMode = 422;
await post(contactMod, contact());
officeMode = "down";
r = await post(contactMod, contact());
officeMode = "up";
later(5 * 60000);
assert.equal((await office.retryOfficeLeads({ alert: () => { throw new Error("boom"); } })).delivered, 1);
assert.ok(saved.has(r.leadId));
assert.equal((await office.retryOfficeLeads({ alert: () => new Promise(() => {}), alertTimeoutMs: 20 })).waiting, 1);

// Turning the connection off keeps the queue, and turning it back on delivers.
reset();
officeMode = "down";
r = await post(contactMod, contact());
delete process.env.SPARKLEAN_OFFICE_LEADS_SECRET;
later(40 * 86400000);
await retryMod.default();
assert.equal((await queued()).length, 1);
assert.equal(await office.retryQueuedOfficeLead(r.leadId), "off");
process.env.SPARKLEAN_OFFICE_LEADS_SECRET = SECRET;
officeMode = "up";
await retryMod.default();
assert.ok(saved.has(r.leadId), "one last attempt is made before retries end");

// Simultaneous deliveries and overlapping retry runs use one id.
reset();
const same = contact();
await Promise.all([post(contactMod, same), post(contactMod, same), post(contactMod, same)]);
assert.equal(saved.size, 1);
reset();
officeMode = "down";
await post(contactMod, contact());
officeMode = "up";
later(5 * 60000);
await Promise.all([office.retryOfficeLeads(), office.retryOfficeLeads()]);
assert.equal(saved.size, 1);
assert.equal((await queued()).length, 0);

// Email failure no longer fails a request that Office holds.
reset();
brevoDown = true;
const again = contact();
r = await post(contactMod, again);
assert.ok(r.status === 200 && r.ok);
r = await post(quoteMod, quote());
assert.ok(r.status === 200 && r.ok);
brevoDown = false;
await post(contactMod, again);
assert.equal(saved.size, 2);
assert.equal(mails.length, 1);
reset();
brevoDown = true;
officeMode = 422;
assert.equal((await post(contactMod, contact())).status, 500);

// Spam never reaches Office until someone releases it.
reset();
const spam = "We provide virtual assistants for your cleaning business.";
await post(contactMod, contact({ "bot-field": "x" }));
r = await post(contactMod, contact({ message: spam }));
assert.equal(attempts[0].needs_review, true);
reset();
process.env.SPARKLEAN_REVIEW_KEY = "review-key-for-tests-only";
await post(contactMod, contact({ message: spam }));
assert.equal(attempts.length, 0);
const [held] = await guard.listHeld();
const call = (form, cookie = "") => review(new Request("https://www.sparklean.co/lead-review", { method: "POST", headers: { cookie, origin: "https://www.sparklean.co" }, body: new URLSearchParams(form).toString() }), { ip: "9.9.9.9" });
const cookie = (await call({ action: "login", key: process.env.SPARKLEAN_REVIEW_KEY })).headers.get("set-cookie").split(";")[0];
const released = await call({ action: "release", id: held.id }, cookie);
assert.match(released.headers.get("location"), /n=office/);
assert.deepEqual(events, ["office", "email"]);
assert.match(mails[0].htmlContent, /office\.example\.com\/leads\/abc/);

// Releasing during an outage with email down still queues the lead.
reset();
await post(contactMod, contact({ message: spam }));
const [held2] = await guard.listHeld();
officeMode = "down";
brevoDown = true;
assert.match((await call({ action: "release", id: held2.id }, cookie)).headers.get("location"), /n=queuedonly/);

// Manual recovery from the review list.
const waiting = `review-${held2.id}`;
const view = async () => (await review(new Request("https://www.sparklean.co/lead-review", { headers: { cookie } }), { ip: "9.9.9.9" })).text();
assert.match(await view(), /Not yet in Sparklean Office \(1\)[\s\S]*No notification email was sent[\s\S]*Retry now/);
assert.equal((await call({ action: "retry", id: waiting })).status, 401);
assert.match((await call({ action: "discard", id: waiting }, cookie)).headers.get("location"), /n=gone/, "active retries cannot be removed");
assert.match((await call({ action: "retry", id: waiting }, cookie)).headers.get("location"), /n=retryfailed/);
officeMode = "up";
assert.match((await call({ action: "retry", id: waiting }, cookie)).headers.get("location"), /n=retried/);
assert.ok(saved.has(waiting));
assert.doesNotMatch(await view(), /Not yet in Sparklean Office/);
officeMode = 422;
r = await post(contactMod, contact());
assert.match((await call({ action: "discard", id: r.leadId }, cookie)).headers.get("location"), /n=dismissed/);
assert.equal((await queued()).length, 0);

process.stdout.write("office leads: all checks passed\n");
