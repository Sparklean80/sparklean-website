/**
 * Sparklean — POST /api/contact-submit
 * Server-accepted contact lead: Blob PENDING + Brevo → { ok, leadId, reportToken }.
 * reportToken returned once; only hash stored on Blob.
 */

import {
  CONVERSION_ACTION,
  INTAKE_SOURCE,
  TRACKING_STATUS,
  OUTBOX_STATUS,
  BREVO_DELIVERY_SEMANTICS,
  canonicalMaterialHash,
  createLeadAtomically,
  ensureOutboxPending,
  deliverOutbox,
  markClaimComplete,
  getOutbox,
  updateLead,
  IdempotencyMaterialConflictError,
  IdempotencyInFlightError,
  OutboxPayloadConflictError,
  DeliveryAmbiguousError,
} from "./lib/leads-store.mjs";
import { alertDeliveryAmbiguous } from "./lib/conversion-alerts.mjs";
import { assertSameSiteOrigin, clipStr, rateLimitCheck } from "./lib/request-guard.mjs";
import { HELD, IN_PROGRESS, RATE_LIMITED, guardSubmission, invalidResponse, replayResponse, requestIp } from "./lib/lead-guard.mjs";
import { validateContact } from "./lib/lead-validation.mjs";
import { shouldForceBrevoFail } from "./lib/preview-brevo-fail.mjs";
import { buildContactLeadHtmlEmail } from "./lib/lead-email-html.mjs";
import {
  contactOfficeLead,
  deliverOfficeLead,
  officeIntake,
  markOfficeLeadEmailFailed,
  officeHasLead,
  officeLeadsConfig,
  officeNoticeHtml,
  withOfficeNoticeText,
} from "./lib/office-leads.mjs";

const MAX_BODY = 40_000;
const PUBLIC_FAILURE =
  "We're having trouble submitting your request right now. Please call Sparklean directly at (239) 888-3588.";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function cors204() {
  return new Response(null, { status: 204 });
}

function parseSender(fromRaw) {
  const s = String(fromRaw || "").trim();
  const br = s.match(/^(.+?)\s*<([^>]+)>$/);
  if (br) {
    return {
      name: br[1].replace(/^["']|["']$/g, "").trim() || "Sparklean Cleaning",
      email: br[2].trim(),
    };
  }
  return { name: "Sparklean Cleaning", email: s || "info@sparklean.co" };
}

async function sendBrevo({ subject, html, text, request, replyToEmail }) {
  if (shouldForceBrevoFail(request)) {
    console.error("[contact-submit] preview-only forced Brevo failure");
    throw new Error("BREVO_FAILED");
  }
  const apiKey = process.env.BREVO_API_KEY;
  const fromRaw =
    (process.env.SPARKLEAN_FROM_EMAIL && process.env.SPARKLEAN_FROM_EMAIL.trim()) || "info@sparklean.co";
  const toEmail =
    (process.env.SPARKLEAN_LEAD_TO && process.env.SPARKLEAN_LEAD_TO.trim()) || "info@sparklean.co";
  const sender = parseSender(fromRaw);
  if (!apiKey) throw new Error("MISSING_EMAIL_CONFIG");

  // From = authenticated Sparklean sender only. Customer address is Reply-To only.
  const replyTo =
    replyToEmail && typeof replyToEmail === "string" && replyToEmail.includes("@")
      ? { email: replyToEmail.trim() }
      : { email: sender.email };

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "Content-Type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify({
      sender,
      to: [{ email: toEmail }],
      replyTo,
      subject,
      htmlContent: html,
      textContent: text,
    }),
  });
  if (!res.ok) {
    console.error("[contact-submit] Brevo failed", res.status);
    throw new Error("BREVO_FAILED");
  }
}

async function notifySlackOptional({ leadId, serviceNeeded, cityArea }) {
  const url = process.env.SPARKLEAN_SLACK_WEBHOOK_URL;
  if (!url) return;
  const text = [
    `*Sparklean contact form*`,
    `ID: \`${leadId}\``,
    serviceNeeded ? `Service: ${serviceNeeded}` : "",
    cityArea ? `Area: ${cityArea}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch (e) {
    console.error("[contact-submit] Slack failed", e);
  }
}

export default async (request, context) => {
  if (request.method === "OPTIONS") return cors204();
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const originGate = assertSameSiteOrigin(request);
  if (!originGate.ok) return json({ error: originGate.error }, originGate.status || 403);

  const rl = rateLimitCheck(`contact:${requestIp(request, context)}`, { windowMs: 60_000, max: 30 });
  if (!rl.ok) return json(RATE_LIMITED.body, RATE_LIMITED.status);

  let raw;
  try {
    raw = await request.text();
  } catch {
    return json({ error: "Invalid body" }, 400);
  }
  if (raw.length > MAX_BODY) return json({ error: "Payload too large" }, 413);

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid body" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid body" }, 400);

  if (body["bot-field"] || body.botField) {
    console.log("[contact-submit] drop trap field");
    return json(HELD.body, HELD.status);
  }

  const valid = validateContact(body);
  if (!valid.ok) {
    const r = invalidResponse(valid);
    return json(r.body, r.status);
  }
  const { fullName, phone, email, propertyType, serviceNeeded, cityArea, preferredTiming, message, consentMarketing } = valid.value;

  let campaign = null;
  if (body.campaign && typeof body.campaign === "object") {
    campaign = {
      gclid: clipStr(body.campaign.gclid, 200) || null,
      gbraid: clipStr(body.campaign.gbraid, 200) || null,
      wbraid: clipStr(body.campaign.wbraid, 200) || null,
    };
  } else {
    campaign = {
      gclid: clipStr(body.gclid, 200) || null,
      gbraid: clipStr(body.gbraid, 200) || null,
      wbraid: clipStr(body.wbraid, 200) || null,
    };
  }

  const receiptId =
    (context && context.requestId) ||
    request.headers.get("x-nf-request-id") ||
    `contact_${Date.now()}`;

  const material = {
    fullName,
    phone,
    email,
    propertyType,
    serviceNeeded,
    cityArea,
    preferredTiming,
    message,
    consentContact: true,
    consentMarketing: Boolean(consentMarketing),
    intakeSource: INTAKE_SOURCE.CONTACT_FORM,
  };
  const materialHash = canonicalMaterialHash(material);

  const fields = { fullName, email, phone, propertyType, serviceNeeded, cityArea, preferredTiming, message };
  const baseSubject = `Sparklean inquiry · Contact form · ${cityArea}`;
  const buildText = (meta) =>
    [
      "SPARKLEAN — CONTACT FORM",
      meta,
      "",
      `Name: ${fullName}`,
      `Phone: ${phone}`,
      `Email: ${email}`,
      `Property: ${propertyType}`,
      `Service: ${serviceNeeded}`,
      `City / area: ${cityArea}`,
      `Timing: ${preferredTiming}`,
      `Marketing consent: ${consentMarketing ? "yes" : "no"}`,
      "",
      "Message:",
      message || "(none)",
    ].join("\n");

  let gate;
  try {
    gate = await guardSubmission({
      form: "contact",
      request,
      context,
      body,
      materialHash,
      material: officeLeadsConfig() ? material : null,
      contactId: email,
      text: [message],
      names: [fullName],
      buildHeld: () => ({
        name: fullName,
        email,
        phone,
        summary: `${serviceNeeded} · ${cityArea}`,
        details: [["Property", propertyType], ["Timing", preferredTiming], ["Message", message || "(none)"]],
        ...(officeLeadsConfig() ? { officeLead: contactOfficeLead(valid.value) } : {}),
        mail: {
          subject: baseSubject,
          text: buildText("Released from the review list"),
          html: buildContactLeadHtmlEmail({ trackingMeta: "Released from the review list", ...fields }),
          replyTo: email,
        },
      }),
    });
  } catch (e) {
    console.error("[contact-submit] guard failed", e && (e.code || e.message));
    return json({ error: PUBLIC_FAILURE }, 500);
  }
  if (gate.stop) return json(gate.stop.body, gate.stop.status);
  const idemKey = gate.idemKey;
  if (gate.flagForReview) campaign = null;

  let created;
  try {
    created = await createLeadAtomically({
      intakeSource: INTAKE_SOURCE.CONTACT_FORM,
      netlifyReceiptId: String(receiptId).slice(0, 120),
      campaign,
      consent: true,
      idempotencyKey: idemKey,
      materialHash: gate.materialHash || materialHash,
      material,
      officeIntake: officeLeadsConfig() ? officeIntake(contactOfficeLead(valid.value), gate.flagForReview) : undefined,
    });
  } catch (e) {
    if (e instanceof IdempotencyMaterialConflictError || (e && e.code === "IDEMPOTENCY_MATERIAL_CONFLICT")) {
      return json({ error: "IDEMPOTENCY_MATERIAL_CONFLICT" }, 409);
    }
    if (e instanceof IdempotencyInFlightError || (e && e.code === "IDEMPOTENCY_IN_FLIGHT")) {
      return json(IN_PROGRESS.body, IN_PROGRESS.status);
    }
    console.error("[contact-submit] Blob create failed", e && e.code);
    return json({ error: PUBLIC_FAILURE }, 500);
  }

  const lead = created.lead;
  let reportToken = created.reportToken;

  if (created.reconciliationRequired) {
    const office = await deliverOfficeLead(lead.leadId, lead.createdAt, contactOfficeLead(valid.value), { intake: lead.officeIntake });
    if (officeHasLead(office)) return json(await replayResponse(lead));
    return json(
      {
        ok: false,
        leadId: lead.leadId,
        code: "DELIVERY_RECONCILIATION_REQUIRED",
        error: PUBLIC_FAILURE,
        deliveryFinality: "unknown",
        semantics: BREVO_DELIVERY_SEMANTICS,
      },
      503
    );
  }

  if (created.idempotentReplay && !created.needsDelivery) {
    return json(gate.flagForReview ? HELD.body : await replayResponse(lead));
  }

  const trackingMeta = [
    `Lead ID: ${lead.leadId}`,
    `trackingStatus: ${TRACKING_STATUS.PENDING}`,
    `conversionAction: ${CONVERSION_ACTION}`,
    lead.gclid ? `gclid: present` : "gclid: none",
    lead.gbraid ? `gbraid: present` : "gbraid: none",
    lead.wbraid ? `wbraid: present` : "wbraid: none",
  ].join(" · ");

  const subject = `${gate.flagForReview ? "[Please check] " : ""}${baseSubject}`.slice(0, 200);
  const office = await deliverOfficeLead(lead.leadId, lead.createdAt, contactOfficeLead(valid.value), {
    needsReview: gate.flagForReview,
    intake: lead.officeIntake,
  });
  const text = withOfficeNoticeText(buildText(trackingMeta), office);

  const html = buildContactLeadHtmlEmail({
    officeNoticeHtml: officeNoticeHtml(office),
    trackingMeta,
    fullName,
    email,
    phone,
    propertyType,
    serviceNeeded,
    cityArea,
    preferredTiming,
    message,
  });

  const payloadHash = materialHash;
  try {
    await ensureOutboxPending(lead.leadId, { payloadHash, channel: "brevo" });
    const delivery = await deliverOutbox(
      lead.leadId,
      async () => {
        await sendBrevo({ subject, html, text, request, replyToEmail: email });
      },
      { payloadHash }
    );
    if (delivery.reconciliationRequired || delivery.ambiguous) {
      await alertDeliveryAmbiguous({ leadId: lead.leadId, intakeSource: INTAKE_SOURCE.CONTACT_FORM });
    }
    if ((delivery.reconciliationRequired || delivery.ambiguous) && !officeHasLead(office)) {
      return json(
        {
          ok: false,
          leadId: lead.leadId,
          code: "DELIVERY_RECONCILIATION_REQUIRED",
          error: PUBLIC_FAILURE,
          deliveryFinality: "unknown",
          semantics: BREVO_DELIVERY_SEMANTICS,
        },
        503
      );
    }
    if (idemKey) await markClaimComplete(idemKey);
    if (delivery.duplicate && created.idempotentReplay) {
      return json(gate.flagForReview ? HELD.body : await replayResponse(lead));
    }
  } catch (e) {
    // When Office or its retry queue holds the lead, a failed notification does not fail the request.
    if (officeHasLead(office)) {
      console.error("[contact-submit] notification email failed", lead.leadId, e && e.message);
      await markOfficeLeadEmailFailed(lead.leadId, office);
    }
    else return emailFailure(e, lead);
  }

  await notifySlackOptional({ leadId: lead.leadId, serviceNeeded, cityArea });

  if (gate.flagForReview) return json(HELD.body, HELD.status);

  return json({
    ok: true,
    leadId: lead.leadId,
    reportToken,
    idempotentReplay: Boolean(created.idempotentReplay),
    receivedAt: new Date().toISOString(),
  });
};

async function emailFailure(e, lead) {
    if (e instanceof OutboxPayloadConflictError || (e && e.code === "OUTBOX_PAYLOAD_CONFLICT")) {
      return json({ error: "OUTBOX_PAYLOAD_CONFLICT" }, 409);
    }
    if (e instanceof DeliveryAmbiguousError || (e && e.code === "DELIVERY_RECONCILIATION_REQUIRED")) {
      try {
        await alertDeliveryAmbiguous({ leadId: lead.leadId, intakeSource: INTAKE_SOURCE.CONTACT_FORM });
      } catch {
        /* alert best-effort */
      }
      return json(
        {
          ok: false,
          leadId: lead.leadId,
          code: "DELIVERY_RECONCILIATION_REQUIRED",
          error: PUBLIC_FAILURE,
          deliveryFinality: "unknown",
          semantics: BREVO_DELIVERY_SEMANTICS,
        },
        503
      );
    }
    if (e && e.message === "OUTBOX_CAS_EXHAUSTED") return json(IN_PROGRESS.body, IN_PROGRESS.status);
    console.error("[contact-submit] email aborted", e && e.message);
    try {
      const box = await getOutbox(lead.leadId);
      if (
        !box ||
        (box.status !== OUTBOX_STATUS.DELIVERED && box.status !== OUTBOX_STATUS.RECONCILIATION_REQUIRED)
      ) {
        await updateLead(lead.leadId, {
          trackingStatus: TRACKING_STATUS.FAILED,
          failureReason: "email_delivery_failed",
        });
      }
    } catch (e2) {
      console.error("[contact-submit] failed to mark FAILED");
    }
    const forced = e && String(e.message || "") === "BREVO_FAILED";
    return json(
      {
        error: PUBLIC_FAILURE,
        code: forced ? "PREVIEW_BREVO_FORCE_FAIL" : "EMAIL_DELIVERY_FAILED",
        ok: false,
        leadId: lead.leadId,
      },
      500
    );
}

// Netlify edge rate limit per visitor IP. Generous enough for shared networks and retries.
export const config = {
  path: "/api/contact-submit",
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ["ip", "domain"] },
};
