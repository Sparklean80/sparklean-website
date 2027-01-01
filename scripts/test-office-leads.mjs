/**
 * Website → Sparklean Office lead delivery.
 * Run: node scripts/test-office-leads.mjs
 */
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import vm from "node:vm";
import fs from "node:fs";
import { renderQuoteLabels, LABELS_PATH } from "./generate-quote-schema.mjs";

const SECRET = "test-only-office-leads-secret-0123456789";
process.env.SPARKLEAN_LEADS_MEMORY = "1";
process.env.BREVO_API_KEY = "test-key";
for (const k of ["OPENAI_API_KEY", "SPARKLEAN_SLACK_WEBHOOK_URL", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "SPARKLEAN_REVIEW_KEY", "SPARKLEAN_OFFICE_API_URL", "SPARKLEAN_OFFICE_LEADS_SECRET", "SPARKLEAN_LEAD_TO", "SPARKLEAN_OPS_EMAIL"]) delete process.env[k];
const logs = [];
console.log = console.warn = console.error = console.info = (...a) => logs.push(a.map(String).join(" "));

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
let conflicts = 0;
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
  // Office refuses the same ID with different content.
  if (dup && JSON.stringify(saved.get(body.external_id)) !== JSON.stringify(body)) {
    conflicts++;
    return new Response('{"error":"submission_conflict"}', { status: 409 });
  }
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

// Each new request from a returning customer is a new lead. Retries reuse it.
const sid = () => randomBytes(16).toString("hex");
for (const [mod, make, change] of [
  [contactMod, contact, (b) => ({ ...b, message: "Something else entirely." })],
  [quoteMod, quote, (b) => ({ ...b, answers: { ...b.answers, notesResidential: "Three dogs." } })],
  [quoteMod, referral, (b) => ({ ...b, answers: { ...b.answers, referredName: "Other Person" } })],
]) {
  reset();
  const a = { ...make(), submissionId: sid() };
  const one = await post(mod, a);
  assert.ok(one.ok && one.leadId, JSON.stringify(one));
  const retry = await post(mod, { ...a, elapsedMs: 90000, submittedAt: "2020-01-01", sourceUrl: "https://www.sparklean.co/other" });
  assert.ok(retry.idempotentReplay && retry.leadId === one.leadId);
  assert.equal(saved.size, 1);
  const b = { ...a, submissionId: sid() };
  const two = await post(mod, b);
  assert.ok(two.ok && two.leadId && two.leadId !== one.leadId && !two.idempotentReplay, "a new request is a new lead");
  assert.equal(saved.size, 2);
  assert.equal((await post(mod, b)).leadId, two.leadId);
  assert.equal((await post(mod, change(a))).status, 409, "a reused ID with other content is refused");
  assert.equal(saved.size, 2);

  // Retry after the email failed, and after a lost reply from Office.
  for (const mode of ["up", "lost-reply"]) {
    reset();
    officeMode = mode;
    brevoDown = true;
    const c1 = { ...make(), submissionId: sid() };
    const x = await post(mod, c1);
    officeMode = "up";
    brevoDown = false;
    const y = await post(mod, { ...c1, sourceUrl: "https://www.sparklean.co/other" });
    assert.ok(y.ok && y.leadId === x.leadId);
    assert.equal(saved.size, 1);
    assert.equal((await queued()).length, 0);
  }
}
reset();
const burst = { ...contact(), submissionId: sid() };
await Promise.all([post(contactMod, burst), post(contactMod, burst), post(contactMod, burst)]);
assert.equal(saved.size, 1);

// A retry keeps the first attempt's review flag and page, even when the queue entry is gone.
reset();
const flagged = { ...quote({ notesResidential: "We provide virtual assistants for your cleaning business." }), submissionId: sid() };
officeMode = "lost-reply";
brevoDown = true;
await post(quoteMod, flagged);
assert.equal(attempts[0].needs_review, true);
for (const e of await queued()) await store.deleteLead(e.key);
officeMode = "up";
brevoDown = false;
assert.ok((await post(quoteMod, { ...flagged, sourceUrl: "https://www.sparklean.co/other" })).ok);
assert.deepEqual(attempts[1], attempts[0]);
assert.equal(conflicts, 0, "no legitimate retry conflicted");

// New IDs with identical content still count toward rate limits.
reset();
const flood = contact();
const codes = [];
for (let i = 0; i <= guard.LIMITS.contactHour; i++) codes.push((await post(contactMod, { ...flood, submissionId: sid() })).status);
assert.equal(codes.at(-1), 429);

// A conflict reported by Office stops automatic retries.
reset();
officeMode = 409;
await post(contactMod, contact());
[kept] = await queued();
assert.ok(kept.data.stopped);
assert.match(office.queuedLeadProblem(kept.data), /different details/);

// The browser helper keeps one ID across retries and starts a new one after success.
{
  const sent = [];
  const storage = new Map();
  let replies = [];
  const el = () => ({ style: {}, setAttribute() {}, appendChild() {} });
  const load = () => {
    const window = {
      crypto: globalThis.crypto,
      sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
    };
    vm.runInNewContext(fs.readFileSync(new URL("../js/lead-guard.js", import.meta.url), "utf8"), {
      window, document: { createElement: el }, setInterval, clearInterval, clearTimeout,
      setTimeout: (fn, ms) => setTimeout(fn, ms > 5000 ? ms : 0),
      fetch: async (url, o) => {
        if (url === "/api/lead-config") return new Response("{}");
        sent.push(JSON.parse(o.body));
        const next = replies.shift() || 200;
        if (next === "net") throw new TypeError("offline");
        return new Response(JSON.stringify(next === 200 ? { ok: true } : { ok: false }), { status: next });
      },
    });
    return window.SparkleanLeadGuard.create(el(), "quote");
  };
  let g = load();
  const body = quote();
  replies = ["net", "net", 500];
  await assert.rejects(g.submit("/api/quote-submit", { ...body, submittedAt: "1" }));
  await g.submit("/api/quote-submit", { ...body, submittedAt: "2" });
  g = load(); // page reloaded before the retry
  await g.submit("/api/quote-submit", { ...body, submittedAt: "3" });
  assert.equal(sent.length, 4);
  assert.match(sent[0].submissionId, /^[a-f0-9]{32}$/);
  assert.equal(new Set(sent.map((s) => s.submissionId)).size, 1, "retries share one ID");
  assert.equal(sent[2].submittedAt, "1", "an in-page retry resends the original request");
  await g.submit("/api/quote-submit", body);
  assert.notEqual(sent[4].submissionId, sent[0].submissionId, "the next request gets a new ID");
  replies = [500];
  await g.submit("/api/quote-submit", body);
  assert.ok(![...storage.values()].join("").includes("Sam Lee"));
  await g.submit("/api/quote-submit", quote({ notesResidential: "Edited." }));
  assert.notEqual(sent[6].submissionId, sent[5].submissionId, "edited answers get a new ID");
}

// Spam never reaches Office until someone releases it.
reset();
const spam = "We provide virtual assistants for your cleaning business.";
await post(contactMod, contact({ "bot-field": "x" }));
r = await post(contactMod, contact({ message: spam }));
assert.equal(attempts[0].needs_review, true);
reset();
process.env.SPARKLEAN_REVIEW_KEY = "review-key-for-tests-only";
const heldBody = { ...contact({ message: spam }), submissionId: sid() };
await post(contactMod, heldBody);
assert.equal(attempts.length, 0);
assert.equal((await post(contactMod, heldBody)).status, 200);
assert.equal((await post(contactMod, { ...heldBody, message: "Different." })).status, 409);
const [held] = await guard.listHeld();
const KEY = process.env.SPARKLEAN_REVIEW_KEY;
const send = (form, { cookie = "", headers = { origin: "https://www.sparklean.co" }, query = "" } = {}) =>
  review(new Request("https://www.sparklean.co/lead-review" + query, { method: "POST", headers: { cookie, ...headers }, body: new URLSearchParams(form).toString() }), { ip: "9.9.9.9" });
const get = (cookie = "", query = "") => review(new Request("https://www.sparklean.co/lead-review" + query, { headers: { cookie } }), { ip: "9.9.9.9" });
const cleanReviewLocation = (loc) => {
  try {
    const u = new URL(loc, "https://www.sparklean.co");
    return u.origin === "https://www.sparklean.co" && u.pathname === "/lead-review" && u.search === "";
  } catch {
    return false;
  }
};
const signIn = async () => {
  const res = await send({ action: "login", key: KEY });
  const set = res.headers.get("set-cookie");
  assert.match(set, /HttpOnly; Secure; SameSite=Strict/);
  assert.ok(!set.includes(KEY) && cleanReviewLocation(res.headers.get("location")));
  return set.split(";")[0];
};
const cookie = await signIn();
const token = (await (await get(cookie)).text()).match(/name="token" value="([a-f0-9]{64})"/)[1];
const call = (form, c = "") => send({ token, ...form }, { cookie: c });
assert.equal((await post(contactMod, { ...heldBody, message: "Different." })).status, 409);
const released = await call({ action: "release", id: held.id }, cookie);
assert.match(released.headers.get("location"), /n=office/);
assert.deepEqual(events, ["office", "email"]);
assert.match(mails[0].htmlContent, /office\.example\.com\/leads\/abc/);
assert.equal((await post(contactMod, { ...heldBody, message: "Different." })).status, 409);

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

// The page and every action refuse anyone who is not signed in on this site.
reset();
await post(contactMod, contact({ message: spam }));
const [held3] = await guard.listHeld();
officeMode = 422;
const stuck = (await post(contactMod, contact())).leadId;
officeMode = "up";
attempts = [];
const otherCookie = await signIn();
const expired = "sl_review=" + guard.signSession(`${Date.now() - 1000}-${sid()}`);
const forged = cookie.slice(0, -1) + (cookie.endsWith("0") ? "1" : "0");
for (const c of ["", expired, forged, "sl_review=" + KEY]) {
  const html = await (await get(c)).text();
  assert.ok(html.includes("Access key") && !html.includes("Jane Smith") && !html.includes('name="token"'));
}
const pasted = await get("", "?key=" + KEY);
assert.equal(pasted.status, 200);
const pastedHtml = await pasted.text();
assert.ok(pastedHtml.includes("Access key") && pastedHtml.includes('history.replaceState(null,"","/lead-review")'));
assert.ok(!pastedHtml.includes(KEY));
const unknownNotice = await get("", "?n=" + KEY);
assert.equal(unknownNotice.status, 200);
assert.ok((await unknownNotice.text()).includes('history.replaceState(null,"","/lead-review")'));
for (const query of ["?foo=bar", "?utm_source=newsletter&utm_medium=email", "?gclid=abc123"]) {
  const stray = await get("", query);
  assert.equal(stray.status, 200, query);
  const html = await stray.text();
  assert.ok(html.includes("Access key") && html.includes('history.replaceState(null,"","/lead-review")'), query);
}
const mixed = await get("", "?n=released&foo=bar");
assert.equal(mixed.status, 200);
assert.ok((await mixed.text()).includes('history.replaceState(null,"","/lead-review?n=released")'));
assert.equal((await get("")).status, 200);
assert.equal((await get("", "?n=released")).status, 200);
assert.ok(!(await (await get("")).text()).includes("history.replaceState"));
assert.equal((await send({ action: "login" }, { query: "?key=" + KEY })).status, 403);
for (const method of ["PUT", "PATCH", "DELETE"]) {
  assert.equal((await review(new Request("https://www.sparklean.co/lead-review", { method, headers: { cookie } }), {})).status, 405);
}
for (const [action, id] of [["retry", stuck], ["discard", stuck], ["release", held3.id], ["dismiss", held3.id], ["logout", ""]]) {
  const form = { action, id, token };
  for (const c of ["", expired, forged]) assert.equal((await send(form, { cookie: c })).status, 401, action);
  assert.equal((await send({ action, id }, { cookie })).status, 403, action);
  assert.equal((await send(form, { cookie: otherCookie })).status, 403, action);
  for (const headers of [{}, { origin: "null" }, { origin: "https://evil.example" }, { origin: "http://www.sparklean.co" }, { origin: "https://www.sparklean.co", "sec-fetch-site": "cross-site" }]) {
    assert.equal((await send(form, { cookie, headers })).status, 403, action);
  }
  await get(cookie, `?action=${action}&id=${id}`);
}
assert.equal(attempts.length, 0);
assert.equal(mails.length, 1);
assert.equal((await queued()).length, 1);
assert.equal((await guard.listHeld()).length, 1);
assert.ok(!(await view()).includes(KEY));
assert.ok(!logs.join("\n").includes(KEY), "the review key is never logged");
assert.match((await call({ action: "logout" }, cookie)).headers.get("set-cookie"), /Max-Age=0/);

process.stdout.write("office leads: all checks passed\n");
