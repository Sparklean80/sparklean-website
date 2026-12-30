/**
 * Delivers accepted form submissions to Sparklean Office, server to server.
 *
 * Off until SPARKLEAN_OFFICE_API_URL and SPARKLEAN_OFFICE_LEADS_SECRET are set.
 * Each submission is written to a queue before the first attempt. The queue entry
 * is removed once Office confirms it; otherwise office-leads-retry keeps trying.
 * The queue lives in the site-wide Netlify Blobs store, so it survives restarts
 * and redeploys. Email is never needed for a retry.
 * Office keys every lead on external_id, so repeats never create a second lead.
 * Office refuses the same external_id with different content, so every attempt
 * for one submission carries the content of the first.
 */
import { createHmac } from "crypto";
import { GUARD_PREFIX, deleteLead, getLead, getRecord, listGuardRecords, nowMs, updateLead, writeCas } from "./leads-store.mjs";
import { buildOfficeNoticeHtml } from "./lead-email-html.mjs";
import { QUOTE_SCHEMA } from "./quote-schema.mjs";
import { QUOTE_LABELS } from "./quote-labels.mjs";

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const QUEUE = "office:";
const BACKOFF_MINUTES = [2, 5, 10, 20, 40, 60];
const INLINE_TIMEOUT_MS = 3000;
const RETRY_TIMEOUT_MS = 8000;
const ALERT_AFTER_MS = 60 * MINUTE;
const ALERT_TIMEOUT_MS = 5000;
/** Automatic retries stop after this. The entry stays for a manual retry. */
export const QUEUE_RETRY_MS = 30 * DAY;

const queueKey = (id) => `${GUARD_PREFIX}${QUEUE}${id}`;

function safeUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    const local = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    if (u.protocol === "https:" || (local && u.protocol === "http:")) return u;
  } catch {
    /* treated as unset */
  }
  return null;
}

export function officeLeadsConfig() {
  const base = safeUrl(process.env.SPARKLEAN_OFFICE_API_URL);
  const secret = String(process.env.SPARKLEAN_OFFICE_LEADS_SECRET || "").trim();
  if (!base || secret.length < 32) return null;
  return { endpoint: new URL("/api/integrations/website/leads", base).href, secret };
}

export function signOfficeLead(secret, timestamp, body) {
  return `v1=${createHmac("sha256", secret).update(`v1.${timestamp}.`).update(body).digest("hex")}`;
}

/* ---------- Mapping form answers ---------- */

const clip = (v, max) => {
  const s = String(v ?? "").trim().slice(0, max).replace(/[\ud800-\udbff]$/, "");
  return s || null;
};

const PROPERTY_TYPES = { house: "House", condo: "Condo", estate: "Estate", office: "Office", facility: "Facility", commercial: "Commercial", other: "Other" };
const TIMING = {
  asap: "As soon as possible",
  "this-week": "This week",
  "next-week": "Next week",
  morning: "Morning preferred",
  afternoon: "Afternoon preferred",
  flexible: "Flexible",
  discuss: "Prefer to discuss",
};
const CITIES = ["Naples", "Bonita Springs", "Estero", "Fort Myers", "Cape Coral"];
const BUSINESS_CATEGORIES = new Set(["commercialOffice", "medicalOffice", "facilityJanitorial", "retailHospitality", "hoaCommunity"]);
const HOME_CATEGORIES = new Set(["residential", "condoHighRise", "luxuryEstate", "moveInOut", "airbnbRental", "innerCircle"]);
const FREQUENCY = { weekly: "weekly", biweekly: "biweekly", monthly: "monthly", oneTime: "none", custom: "custom" };

function rows(list) {
  return list
    .map(([label, value]) => ({ label: clip(label, 120), value: clip(value, 2000) }))
    .filter((r) => r.label && r.value)
    .slice(0, 60);
}

/** Keeps only the path of the page, without query strings. */
function pagePath(raw) {
  try {
    return clip(new URL(raw).pathname, 500);
  } catch {
    return null;
  }
}

export function contactOfficeLead(v) {
  const business = ["office", "facility", "commercial"].includes(v.propertyType);
  const home = ["house", "condo", "estate"].includes(v.propertyType);
  return {
    form: "contact",
    full_name: clip(v.fullName, 200),
    phone: clip(v.phone, 40),
    email: clip(v.email, 254),
    service_requested: clip(v.serviceNeeded, 200),
    property_location: clip(v.cityArea, 200),
    property_city: CITIES.includes(v.cityArea) ? v.cityArea : null,
    property_kind: business ? "business" : home ? "residential" : null,
    message: clip(v.message, 8000),
    details: rows([
      ["Property type", PROPERTY_TYPES[v.propertyType] || v.propertyType],
      ["Preferred timing", TIMING[v.preferredTiming] || v.preferredTiming],
    ]),
    marketing_consent: Boolean(v.consentMarketing),
  };
}

export function quoteOfficeLead({ answers, isReferral, serviceLabel, intakePreset, sourceUrl, zipCity = {} }) {
  const category = answers.serviceCategory;
  const specs = (QUOTE_SCHEMA.categories[category] || { fields: {} }).fields;
  const labels = QUOTE_LABELS[category] || {};
  const shown = (k) => (labels[k] && labels[k].options && labels[k].options[answers[k]]) || answers[k];
  const skip = new Set(["fullName", "phone", "email", "referredName", "referredPhone", "referredEmail", "referralPermission", "referralConsent"]);
  const notes = [];
  const details = [];
  for (const [k, spec] of Object.entries(specs)) {
    if (!answers[k] || skip.has(k)) continue;
    if (spec.type === "textarea") notes.push(answers[k]);
    else details.push([(labels[k] && labels[k].label) || k, shown(k)]);
  }
  const base = {
    service_requested: clip(serviceLabel, 200),
    message: clip(notes.join("\n\n"), 8000),
    source_page: pagePath(sourceUrl),
  };

  if (isReferral) {
    // The referred person is the prospect. The sender is recorded as the referrer.
    // Both confirmations travel with the lead. They cover an introduction and
    // follow-up by Office only, so marketing stays off.
    if (answers.referralPermission !== "yes" || answers.referralConsent !== "agree") return null;
    return {
      ...base,
      form: "referral",
      full_name: clip(answers.referredName, 200),
      phone: clip(answers.referredPhone, 40),
      email: clip(answers.referredEmail, 254),
      referred_by: clip(answers.fullName, 200),
      property_kind: answers.referralType === "commercial" ? "business" : answers.referralType === "homeowner" ? "residential" : null,
      contact_permissions: [
        { kind: "referral_permission", granted: true, statement: clip(shown("referralPermission"), 300) },
        { kind: "referral_consent", granted: true, statement: clip(shown("referralConsent"), 300) },
      ],
      marketing_consent: false,
      details: rows([["Referrer phone", answers.phone], ["Referrer email", answers.email], ...details]),
    };
  }

  const location = String(answers.location || "").trim();
  const zip = (location.match(/\b\d{5}\b/) || [null])[0];
  const named = CITIES.find((c) => location.toLowerCase().includes(c.toLowerCase()));
  const city = (zip && zipCity[zip]) || named || null;
  if (intakePreset === "paidMinimum" || answers.leadSource === "paid_intake") details.push(["Came from", "Paid ad form"]);
  return {
    ...base,
    form: "quote",
    full_name: clip(answers.fullName, 200),
    phone: clip(answers.phone, 40),
    email: clip(answers.email, 254),
    property_location: clip(city && location === zip ? `${city} ${zip}` : location, 200),
    property_city: city,
    property_postal_code: zip,
    property_kind: BUSINESS_CATEGORIES.has(category) ? "business" : HOME_CATEGORIES.has(category) ? "residential" : null,
    frequency: FREQUENCY[answers.frequency || answers.frequencyEstate] || (category === "moveInOut" ? "none" : null),
    details: rows(details),
  };
}

/* ---------- Delivery ---------- */

async function post(config, payload, timeoutMs) {
  // The same bytes are signed and sent.
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const timestamp = String(Math.floor(Date.now() / 1000));
  try {
    const res = await fetch(config.endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "content-type": "application/json",
        "x-sparklean-timestamp": timestamp,
        "x-sparklean-signature": signOfficeLead(config.secret, timestamp, body),
      },
      body,
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data && data.ok === true && data.lead_id) {
      const url = safeUrl(data.office_url);
      return { ok: true, officeId: String(data.lead_id), url: url ? url.href : null };
    }
    // 400, 409, 413 and 422 mean Office will never accept this content. Everything else
    // (outage, wrong secret, intake switched off) can recover, so keep retrying.
    return { ok: false, permanent: [400, 409, 413, 422].includes(res.status), error: `http_${res.status}` };
  } catch (e) {
    return { ok: false, permanent: false, error: e && e.name === "TimeoutError" ? "timeout" : "network" };
  }
}

const nextDelay = (attempts) => BACKOFF_MINUTES[Math.min(attempts, BACKOFF_MINUTES.length) - 1] * MINUTE;

/**
 * Kept on the website's lead record from the start. These are the only values
 * that can differ between attempts at one request. No personal details.
 */
export function officeIntake(lead, needsReview) {
  if (!lead) return undefined;
  return { needsReview: Boolean(needsReview), ...("source_page" in lead ? { sourcePage: lead.source_page } : {}) };
}

/** Remembers that Office has this submission, so a later retry does not resend it. */
async function rememberSaved(id, result) {
  try {
    const lead = await getLead(id);
    if (lead && lead.officeIntake && !lead.officeIntake.saved) {
      await updateLead(id, { officeIntake: { ...lead.officeIntake, saved: { url: result.url } } });
    }
  } catch (e) {
    console.error("[office-leads] could not record delivery", id, e && (e.code || e.message));
  }
}

async function settle(key, entry, etag, result) {
  if (result.ok) {
    await rememberSaved(entry.id, result);
    await deleteLead(key);
    return;
  }
  const attempts = (entry.attempts || 0) + 1;
  const next = {
    ...entry,
    attempts,
    lastError: result.error,
    lastAttemptAt: nowMs(),
    stopped: Boolean(result.permanent) || Boolean(entry.expired),
    nextAttemptAt: nowMs() + nextDelay(attempts),
  };
  await writeCas(key, next, etag);
  return next;
}

/**
 * @returns {Promise<{ state: "off" | "saved" | "queued" | "failed", url?: string | null }>}
 * Never throws, so the email notification always gets its turn.
 */
export async function deliverOfficeLead(id, submittedAt, lead, { needsReview = false, intake = null } = {}) {
  const config = officeLeadsConfig();
  if (!config || !lead) return { state: "off" };
  if (intake && intake.saved) return { state: "saved", url: intake.saved.url };
  const key = queueKey(id);
  let entry = null;
  let etag = null;
  const now = nowMs();
  const at = Date.parse(submittedAt);
  const payload = {
    ...lead,
    ...(intake && "sourcePage" in intake ? { source_page: intake.sourcePage } : {}),
    external_id: id,
    submitted_at: new Date(Number.isFinite(at) ? at : now).toISOString(),
    needs_review: Boolean(intake ? intake.needsReview : needsReview),
  };
  try {
    const fresh = {
      id,
      queuedAt: now,
      // Leaves room for this attempt before the scheduled retry picks it up.
      nextAttemptAt: now + MINUTE,
      attempts: 0,
      payload,
    };
    try {
      etag = await writeCas(key, fresh, null);
      entry = fresh;
    } catch (e) {
      if (!e || e.code !== "CAS_CONFLICT") throw e;
      const rec = await getRecord(key);
      if (rec) ({ data: entry, etag } = rec);
      else entry = fresh;
    }
  } catch (e) {
    console.error("[office-leads] queue write failed", id, e && (e.code || e.message));
    entry = { payload };
  }

  const result = await post(config, entry.payload, INLINE_TIMEOUT_MS);
  if (!result.ok) console.error("[office-leads] delivery failed", id, result.error);
  if (etag) {
    try {
      await settle(key, entry, etag, result);
    } catch (e) {
      // A leftover entry is harmless: the retry gets the same lead back.
      console.error("[office-leads] queue update failed", id, e && (e.code || e.message));
    }
  } else if (result.ok) {
    await rememberSaved(id, result);
  }
  if (result.ok) return { state: "saved", url: result.url };
  return { state: etag && !result.permanent ? "queued" : "failed" };
}

/** Records that no notification email went out for a queued lead. Never throws. */
export async function markOfficeLeadEmailFailed(id, result) {
  if (!result || result.state !== "queued") return;
  try {
    const key = queueKey(id);
    const rec = await getRecord(key);
    if (rec && !rec.data.emailFailed) await writeCas(key, { ...rec.data, emailFailed: true }, rec.etag);
  } catch (e) {
    console.error("[office-leads] could not record email failure", id, e && (e.code || e.message));
  }
}

/** True when the request is safe even if the email notification fails. */
export const officeHasLead = (r) => r.state === "saved" || r.state === "queued";

export function officeNotice(result) {
  if (result.state === "saved") return { text: "This request is saved in Sparklean Office.", url: result.url };
  if (result.state === "queued") return { text: "Sparklean Office is not responding. This request will be added automatically once it is back. This email is your backup copy." };
  if (result.state === "failed") return { text: "This request could not be added to Sparklean Office. Please follow up from this email." };
  return null;
}

export function officeNoticeHtml(result) {
  const notice = officeNotice(result);
  return notice ? buildOfficeNoticeHtml(notice) : "";
}

export function withOfficeNoticeText(text, result) {
  const notice = officeNotice(result);
  return notice ? `${notice.text}${notice.url ? `\n${notice.url}` : ""}\n\n${text}` : text;
}

/** Adds the notice to an email that was built earlier (released from review). */
export function withOfficeNotice(mail, result) {
  const notice = officeNoticeHtml(result);
  if (!notice) return mail;
  return {
    ...mail,
    text: withOfficeNoticeText(mail.text, result),
    html: mail.html ? mail.html.replace(/(<tr><td style="padding:20px 24px[^"]*">)/, `$1${notice.replace(/\$/g, "$$$$")}`) : mail.html,
  };
}

const ignoreConflict = (e) => {
  if (!e || e.code !== "CAS_CONFLICT") throw e;
  return null;
};

/** Email problems, including a hung provider, never affect delivery. */
async function notify(send, arg, timeoutMs) {
  let timer;
  try {
    await Promise.race([
      Promise.resolve().then(() => send(arg)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
      }),
    ]);
    return true;
  } catch (e) {
    console.error("[office-leads] alert failed", e && e.message);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function flag(key, patch) {
  const rec = await getRecord(key);
  if (rec) await writeCas(key, { ...rec.data, ...patch }, rec.etag).catch(() => {});
}

/** Scheduled pass over everything still waiting. */
export async function retryOfficeLeads({ alert, finalNotice, budgetMs = 14000, alertTimeoutMs = ALERT_TIMEOUT_MS } = {}) {
  const config = officeLeadsConfig();
  const out = { waiting: 0, delivered: 0, failed: 0, expired: 0 };
  if (!config) return out;
  const started = Date.now();
  const entries = (await listGuardRecords(QUEUE)).sort((a, b) => a.data.queuedAt - b.data.queuedAt);
  out.waiting = entries.length;
  const stuck = [];
  const ended = [];
  let outage = false;

  for (const { key } of entries) {
    if (Date.now() - started > budgetMs) break;
    try {
      const rec = await getRecord(key);
      if (!rec) continue;
      const entry = rec.data;
      const age = nowMs() - entry.queuedAt;
      let current = entry;
      if (!entry.expired && age > QUEUE_RETRY_MS) {
        // One last attempt, then stop retrying and keep the entry for recovery.
        let result = { ok: false, permanent: false, error: entry.lastError || "expired" };
        if (!entry.stopped && !outage) {
          result = await post(config, entry.payload, RETRY_TIMEOUT_MS);
          if (result.ok) {
            await rememberSaved(entry.id, result);
            await deleteLead(key);
            out.delivered++;
            continue;
          }
          outage = !result.permanent;
        }
        console.error("[office-leads] automatic retries ended after 30 days", entry.id);
        current = { ...entry, expired: true, stopped: true, lastError: result.error };
        if (!(await writeCas(key, current, rec.etag).catch(ignoreConflict))) continue;
        out.expired++;
      } else if (!entry.stopped && !outage && entry.nextAttemptAt <= nowMs()) {
        const result = await post(config, entry.payload, RETRY_TIMEOUT_MS);
        if (result.ok) {
          await settle(key, entry, rec.etag, result);
          out.delivered++;
          continue;
        }
        out.failed++;
        outage = !result.permanent;
        current = await settle(key, entry, rec.etag, result).catch(ignoreConflict);
        if (!current) continue;
      }
      if (current.expired) {
        if (!current.finalNoticeSent) ended.push({ key, entry: current });
      } else if (!current.alerted && (current.stopped || age > ALERT_AFTER_MS)) stuck.push(key);
    } catch (e) {
      // One unreadable entry must not hold up the rest.
      console.error("[office-leads] retry skipped", key, e && (e.code || e.message));
    }
  }

  if (alert && stuck.length && (await notify(alert, stuck.length, alertTimeoutMs))) {
    for (const key of stuck) await flag(key, { alerted: true }).catch(() => {});
  }
  if (finalNotice) {
    for (const { key, entry } of ended) {
      if (Date.now() - started > budgetMs) break;
      if (!(await notify(finalNotice, entry, alertTimeoutMs))) break;
      await flag(key, { finalNoticeSent: true }).catch(() => {});
    }
  }
  return out;
}

/* ---------- Manual recovery from /lead-review ---------- */

/** Label and value pairs for a queued submission. */
export function queuedLeadRows(p) {
  return [
    ["Name", p.full_name],
    ["Phone", p.phone],
    ["Email", p.email],
    ["Service", p.service_requested],
    ["Location", p.property_location],
    ["Referred by", p.referred_by],
    ...(p.contact_permissions || []).map((c) => ["Referrer confirmed", c.statement]),
    ...(p.details || []).map((d) => [d.label, d.value]),
    ["Message", p.message],
  ].filter(([, v]) => v);
}

export function queuedLeadProblem(entry) {
  const e = entry.lastError || "";
  if (e === "http_401") return "Office refused the connection. The shared leads secret may not match.";
  if (e === "http_503") return "Office is unavailable or lead intake is switched off.";
  if (e === "http_404") return "This version of Office does not accept website leads.";
  if (e === "http_409") return "Office already has a lead with this ID and different details. Check Office before removing this one.";
  if (["http_400", "http_413", "http_422"].includes(e)) return `Office could not accept this submission (${e.slice(5)}).`;
  return e ? "Office did not respond." : "Waiting for the first attempt.";
}

export async function listQueuedOfficeLeads() {
  return (await listGuardRecords(QUEUE)).map((r) => r.data).sort((a, b) => a.queuedAt - b.queuedAt);
}

const validId = (id) => /^[A-Za-z0-9_-]{8,100}$/.test(String(id || ""));

/** Tries one queued submission now. Returns "saved", "failed", "off", or "gone". */
export async function retryQueuedOfficeLead(id) {
  if (!validId(id)) return "gone";
  const config = officeLeadsConfig();
  if (!config) return "off";
  const key = queueKey(id);
  const rec = await getRecord(key);
  if (!rec) return "gone";
  const result = await post(config, rec.data.payload, RETRY_TIMEOUT_MS);
  await settle(key, rec.data, rec.etag, result).catch(ignoreConflict);
  return result.ok ? "saved" : "failed";
}

/** Removes a submission that is no longer retried automatically. */
export async function removeQueuedOfficeLead(id) {
  if (!validId(id)) return false;
  const key = queueKey(id);
  const rec = await getRecord(key);
  if (!rec || !rec.data.stopped) return false;
  await deleteLead(key);
  return true;
}
