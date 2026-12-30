/**
 * Shared gate for contact-submit and quote-submit:
 * rate limits → Turnstile → duplicate check → spam scoring → review list.
 */
import { createHmac } from "crypto";
import {
  GUARD_PREFIX,
  TRACKING_STATUS,
  deleteLead,
  getIdempotentClaim,
  getIdempotentLeadId,
  getRecord,
  listGuardRecords,
  nowMs,
  reissueReportToken,
  writeCas,
} from "./leads-store.mjs";
import { clientIp, hashToken } from "./request-guard.mjs";
import { screenLead } from "./lead-spam-filter.mjs";
import { verifyTurnstile } from "./turnstile.mjs";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PHONE = "(239) 888-3588";

/** Distinct submissions allowed. Retries of the same submission are not counted again. */
export const LIMITS = {
  ipHour: 20,
  ipDay: 60,
  contactHour: 8,
  unverifiedIpHour: 3,
  unverifiedDay: 15,
  reviewDay: 200,
};
export const REVIEW_RETENTION_MS = 30 * DAY;
export const REVIEW_URL = "https://www.sparklean.co/lead-review";

export const RATE_LIMITED = {
  status: 429,
  body: { ok: false, code: "RATE_LIMITED", error: `We've received several requests from your connection. Please wait a few minutes and try again, or call us at ${PHONE}.` },
};
const VERIFY_RETRY = {
  status: 403,
  body: { ok: false, code: "VERIFY_RETRY", error: `Please complete the quick security check and send again. Your answers are saved. You can also call us at ${PHONE}.` },
};
export const HELD = { status: 200, body: { ok: true, accepted: true } };
export const IN_PROGRESS = {
  status: 503,
  body: { ok: false, code: "IDEMPOTENCY_IN_FLIGHT", error: `We're still sending your request. Please try again in a moment, or call us at ${PHONE}.` },
};

const CONFLICT = {
  status: 409,
  body: { ok: false, code: "IDEMPOTENCY_MATERIAL_CONFLICT", error: "IDEMPOTENCY_MATERIAL_CONFLICT" },
};

export function invalidResponse(result) {
  return { status: 400, body: { ok: false, code: "INVALID_FIELD", field: result.field, error: result.error } };
}

export function requestIp(request, context) {
  return (context && context.ip) || request.headers.get("x-nf-client-connection-ip") || clientIp(request);
}

const short = (s) => hashToken(s).slice(0, 32);

export function reviewKey() {
  const k = String(process.env.SPARKLEAN_REVIEW_KEY || "").trim();
  return k.length >= 16 ? k : "";
}

async function mutate(key, fn) {
  for (let i = 0; i < 8; i++) {
    const rec = await getRecord(key);
    const next = fn(rec ? rec.data : null);
    if (!next) return false;
    try {
      await writeCas(key, next, rec ? rec.etag : null);
      return true;
    } catch (e) {
      if (!e || e.code !== "CAS_CONFLICT") throw e;
      await new Promise((r) => setTimeout(r, 10 + Math.random() * 40));
    }
  }
  return false;
}

/** Counts distinct submissions in a rolling window. */
async function take(bucket, id, windowMs, max) {
  const now = nowMs();
  const tag = id.slice(0, 16);
  return mutate(`${GUARD_PREFIX}rl:${bucket}`, (cur) => {
    const hits = ((cur && cur.hits) || []).filter((h) => now - h[0] < windowMs);
    if (hits.some((h) => h[1] === tag)) return null;
    if (hits.length >= max) return null;
    hits.push([now, tag]);
    return { hits, expiresAt: now + windowMs };
  }).then(async (wrote) => {
    if (wrote) return true;
    const rec = await getRecord(`${GUARD_PREFIX}rl:${bucket}`);
    return Boolean(rec && rec.data.hits.some((h) => h[1] === tag && now - h[0] < windowMs));
  });
}

/** Same content within about a day maps to the same idempotency key. */
async function dedupeKey(form, materialHash) {
  const day = Math.floor(nowMs() / DAY);
  const make = (d) => `dd-${form}-${d}-${materialHash.slice(0, 48)}`;
  const prev = make(day - 1);
  if ((await getIdempotentLeadId(prev)) || (await getRecord(reviewRecordKey(prev)))) return prev;
  return make(day);
}

const reviewRecordKey = (idemKey) => `${GUARD_PREFIX}review:${short(idemKey)}`;

function exactJson(value) {
  if (Array.isArray(value)) return `[${value.map(exactJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${exactJson(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * The browser gives each request its own ID and keeps it across retries.
 * Without one (an older cached page), same-content matching still applies.
 */
function submissionKey(form, body) {
  const id = body.submissionId;
  return typeof id === "string" && /^[a-f0-9]{32}$/.test(id) ? `sub-${form}-${hashToken(id).slice(0, 48)}` : null;
}

/**
 * Pass `material` to identify each request by the browser's submission ID.
 * @returns {Promise<{ stop?: {status:number, body:object}, idemKey?: string, materialHash?: string, flagForReview?: boolean }>}
 */
export async function guardSubmission({ form, request, context, body, materialHash, material, contactId, text, names, buildHeld }) {
  const ip = requestIp(request, context);
  const ipId = short(`ip:${ip}`);
  const elapsedMs = typeof body.elapsedMs === "number" ? body.elapsedMs : null;
  const subKey = material ? submissionKey(form, body) : null;
  // Each distinct request counts toward the limits, even with identical content.
  const countId = subKey ? short(subKey) : materialHash;
  const boundHash = subKey ? hashToken(exactJson(material)) : materialHash;
  const bound = subKey ? { materialHash: boundHash } : {};

  if (!(await take(`iph:${ipId}`, countId, HOUR, LIMITS.ipHour))) return { stop: RATE_LIMITED };
  if (!(await take(`ipd:${ipId}`, countId, DAY, LIMITS.ipDay))) return { stop: RATE_LIMITED };

  const check = await verifyTurnstile(body.turnstileToken, { request, ip, action: form });
  if (check.status === "retry") return { stop: VERIFY_RETRY };
  // A customer whose browser cannot run the check can still reach the review list.
  if (check.status === "missing" && body.turnstileUnavailable !== true) return { stop: VERIFY_RETRY };
  const unverified = check.status === "missing" || check.status === "unavailable";

  if (contactId && !(await take(`c:${short(`c:${contactId.toLowerCase()}`)}`, countId, HOUR, LIMITS.contactHour))) {
    return { stop: RATE_LIMITED };
  }

  const idemKey = subKey || (await dedupeKey(form, materialHash));
  const held = await getRecord(reviewRecordKey(idemKey));
  if (held) return { stop: subKey && held.data.materialHash !== boundHash ? CONFLICT : HELD };
  // Already accepted once: let the idempotent path answer.
  const claim = await getIdempotentClaim(idemKey);
  if (claim) return subKey && claim.materialHash !== boundHash ? { stop: CONFLICT } : { idemKey, ...bound };

  const verdict = screenLead({ text, names, elapsedMs, unverified });
  if (verdict.action === "accept") return { idemKey, ...bound };
  console.log(`[${form}-submit] ${verdict.action}`, verdict.score, verdict.reasons.join("; "));
  if (verdict.action === "drop") return { stop: HELD };

  if (check.status === "missing") {
    if (!(await take(`uip:${ipId}`, countId, HOUR, LIMITS.unverifiedIpHour))) return { stop: RATE_LIMITED };
    if (!(await take("uall", countId, DAY, LIMITS.unverifiedDay))) return { stop: VERIFY_RETRY };
  }

  // Without a review key nobody could open the list, so deliver with a marker.
  if (!reviewKey()) return { idemKey, ...bound, flagForReview: true };

  if (!(await take("review", countId, DAY, LIMITS.reviewDay))) return { stop: RATE_LIMITED };
  const now = nowMs();
  try {
    await writeCas(
      reviewRecordKey(idemKey),
      {
        id: short(idemKey),
        form,
        status: "held",
        createdAt: new Date(now).toISOString(),
        expiresAt: now + REVIEW_RETENTION_MS,
        score: verdict.score,
        reasons: verdict.reasons,
        ...buildHeld(),
        ...bound,
      },
      null
    );
  } catch (e) {
    if (!e || e.code !== "CAS_CONFLICT") throw e;
  }
  return { stop: HELD };
}

/**
 * Answer for a repeated submission. If the first response never reached the
 * browser, hand back a token so the conversion is still recorded once.
 */
export async function replayResponse(lead) {
  let reportToken = null;
  if (lead.trackingStatus === TRACKING_STATUS.PENDING && nowMs() - Date.parse(lead.createdAt) < HOUR) {
    reportToken = (await reissueReportToken(lead.leadId)).reportToken;
  }
  return { ok: true, accepted: true, leadId: lead.leadId, reportToken, idempotentReplay: true, receivedAt: new Date().toISOString() };
}

export async function listHeld() {
  const now = nowMs();
  return (await listGuardRecords("review:"))
    .map((r) => r.data)
    .filter((d) => d.status === "held" && d.expiresAt > now)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Claims a held item so it can only be released or dismissed once. */
export async function resolveHeld(id, status) {
  if (!/^[a-f0-9]{32}$/.test(String(id))) return null;
  const key = `${GUARD_PREFIX}review:${id}`;
  const rec = await getRecord(key);
  if (!rec || rec.data.status !== "held") return null;
  // Keep a marker without personal details so a repeat stays suppressed.
  const marker = { id, status, createdAt: rec.data.createdAt, expiresAt: nowMs() + 2 * DAY };
  if (rec.data.materialHash) marker.materialHash = rec.data.materialHash;
  try {
    await writeCas(key, marker, rec.etag);
  } catch (e) {
    if (e && e.code === "CAS_CONFLICT") return null;
    throw e;
  }
  return {
    item: rec.data,
    restore: async () => {
      const cur = await getRecord(key);
      if (cur) await writeCas(key, rec.data, cur.etag);
    },
  };
}

export async function purgeExpired() {
  const now = nowMs();
  let removed = 0;
  for (const prefix of ["rl:", "review:"]) {
    for (const { key, data } of await listGuardRecords(prefix)) {
      if (data.expiresAt && data.expiresAt < now) {
        await deleteLead(key);
        removed++;
      }
    }
  }
  return removed;
}

export function signSession(exp) {
  return `${exp}.${createHmac("sha256", reviewKey()).update(`review:${exp}`).digest("hex")}`;
}

/** Token every review action must carry. Valid only for the session it was issued to. */
export function reviewActionToken(session) {
  return createHmac("sha256", reviewKey()).update(`review-action:${session}`).digest("hex");
}

export async function sendMail({ subject, html, text, replyTo }) {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey) throw new Error("MISSING_EMAIL_CONFIG");
  const from = (process.env.SPARKLEAN_FROM_EMAIL || "").trim() || "info@sparklean.co";
  const to = (process.env.SPARKLEAN_LEAD_TO || "").trim() || "info@sparklean.co";
  const m = from.match(/^(.+?)\s*<([^>]+)>$/);
  const sender = m ? { name: m[1].replace(/^["']|["']$/g, "").trim(), email: m[2].trim() } : { name: "Sparklean Cleaning", email: from };
  const payload = { sender, to: [{ email: to }], subject, textContent: text };
  if (html) payload.htmlContent = html;
  if (replyTo && replyTo.includes("@")) payload.replyTo = { email: replyTo };
  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: { accept: "application/json", "Content-Type": "application/json", "api-key": apiKey },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("BREVO_FAILED");
}

export async function loginAttemptAllowed(ip) {
  return take(`login:${short(`ip:${ip}`)}`, `${nowMs().toString(36)}${Math.random().toString(36).slice(2)}`, HOUR, 10);
}
