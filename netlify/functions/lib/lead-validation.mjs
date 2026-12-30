/**
 * Server-side checks for both lead forms. Values must match the form controls.
 * Phone numbers from any area code or country are accepted.
 */
import { QUOTE_SCHEMA } from "./quote-schema.mjs";

export const CONTACT_OPTIONS = {
  propertyType: ["house", "condo", "estate", "office", "facility", "commercial", "other"],
  serviceNeeded: [
    "Recurring residential cleaning",
    "Deep cleaning",
    "Move-in / move-out cleaning",
    "Vacation rental cleaning",
    "Commercial / office cleaning",
    "Hotel / resort cleaning",
    "Post-construction cleaning",
    "Windows / specialized cleaning",
    "Sparklean Inner Circle / recurring membership",
    "Other cleaning request",
  ],
  cityArea: ["Naples", "Bonita Springs", "Estero", "Fort Myers", "Cape Coral", "Other nearby Southwest Florida"],
  preferredTiming: ["asap", "this-week", "next-week", "morning", "afternoon", "flexible", "discuss"],
};

export const CONTACT_LIMITS = { fullName: 120, phone: 32, email: 160, message: 4000 };

const LABELS = {
  fullName: "your name",
  phone: "your phone number",
  email: "your email address",
  location: "your city or ZIP code",
  propertyType: "a property type",
  serviceNeeded: "a service",
  cityArea: "a city or area",
  preferredTiming: "a preferred time",
  message: "your message",
};

const QUOTE_PRESETS = new Set(["paidMinimum", "innerCircle", "referral", "recurringResidential", "airbnbRental"]);

class Invalid extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

const invalid = (field, message) => {
  throw new Invalid(field, message);
};

function text(value, field, max, { required = false, multiline = false } = {}) {
  if (value != null && typeof value !== "string") invalid(field, `Please check ${LABELS[field] || "your answers"}.`);
  let v = (value || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  if (!multiline) v = v.replace(/\s+/g, " ");
  if (v.length > max) invalid(field, `Please shorten ${LABELS[field] || "your answer"} to ${max} characters or fewer.`);
  if (required && !v) invalid(field, `Please enter ${LABELS[field] || "the missing answer"}.`);
  return v;
}

function choice(value, field, options) {
  const v = typeof value === "string" ? value.trim() : "";
  if (!options.includes(v)) {
    invalid(field, `Please choose ${LABELS[field] || "one of the options"}. If the list looks different, refresh the page and try again.`);
  }
  return v;
}

export function isValidEmail(v) {
  return /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(v);
}

export function isValidPhone(v) {
  const digits = v.replace(/\D/g, "").length;
  return digits >= 10 && digits <= 20;
}

function phone(v, field) {
  if (v && !isValidPhone(v)) invalid(field, "Please enter a full phone number, including the area code.");
  return v;
}

function email(v, field) {
  if (v && !isValidEmail(v)) invalid(field, "Please enter a valid email address.");
  return v;
}

function guard(fn) {
  try {
    return { ok: true, value: fn() };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, field: e.field, error: e.message };
    throw e;
  }
}

const checked = (v) => v === "yes" || v === true || v === "on";

export function validateContact(body) {
  return guard(() => {
    const out = {
      fullName: text(body.fullName, "fullName", CONTACT_LIMITS.fullName, { required: true }),
      phone: phone(text(body.phone, "phone", CONTACT_LIMITS.phone, { required: true }), "phone"),
      email: email(text(body.email, "email", CONTACT_LIMITS.email, { required: true }), "email"),
    };
    for (const [k, options] of Object.entries(CONTACT_OPTIONS)) out[k] = choice(body[k], k, options);
    out.message = text(body.message, "message", CONTACT_LIMITS.message, { multiline: true });
    out.consentContact = checked(body.consentContact);
    if (!out.consentContact) invalid("consentContact", "Please confirm you agree to be contacted about your inquiry.");
    out.consentMarketing = checked(body.consentMarketing);
    return out;
  });
}

function quoteField(raw, key, spec, required) {
  if (spec.type === "select") {
    if (!required && (raw == null || raw === "")) return "";
    return choice(raw, key, spec.options);
  }
  const v = text(raw, key, spec.max, { required, multiline: spec.type === "textarea" });
  if (spec.type === "tel") return phone(v, key);
  if (spec.type === "email") return email(v, key);
  return v;
}

/** Returns cleaned answers plus the trusted service label and preset. */
export function validateQuote(body) {
  return guard(() => {
    const raw = body.answers;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) invalid("answers", "Please complete the form.");
    const preset = body.intakePreset == null || body.intakePreset === "" ? null : body.intakePreset;
    if (preset !== null && !QUOTE_PRESETS.has(preset)) invalid("intakePreset", "Please refresh the page and try again.");

    const isReferral = raw.serviceCategory === "referral" || raw.leadSource === "referral" || preset === "referral";
    const category = isReferral ? "referral" : choice(raw.serviceCategory, "serviceCategory", Object.keys(QUOTE_SCHEMA.categories));
    const def = QUOTE_SCHEMA.categories[category];
    const specs = isReferral ? def.fields : { ...QUOTE_SCHEMA.universal, ...def.fields };
    const required = isReferral
      ? new Set(["fullName", "referredName", "referralType", "referralPermission", "referralConsent"])
      : new Set(["fullName", "phone", "email", "location"]);

    const answers = {};
    for (const key of Object.keys(raw)) {
      if (key === "serviceCategory" || key === "leadSource" || key === "intakeMode") continue;
      if (isReferral && key === "location") continue;
      if (!Object.hasOwn(specs, key)) invalid(key, "Please refresh the page and try again.");
    }
    for (const [key, spec] of Object.entries(specs)) {
      const v = quoteField(raw[key], key, spec, required.has(key));
      if (v) answers[key] = v;
    }
    answers.serviceCategory = category;

    if (isReferral) {
      answers.leadSource = "referral";
      answers.location = "five service cities (referral)";
    } else {
      if (raw.leadSource) answers.leadSource = choice(raw.leadSource, "leadSource", ["paid_intake"]);
      if (raw.intakeMode) answers.intakeMode = choice(raw.intakeMode, "intakeMode", ["paid_minimum"]);
    }

    const freeText = Object.entries(specs)
      .filter(([k, s]) => (s.type === "text" || s.type === "textarea") && !/name$/i.test(k) && answers[k])
      .map(([k]) => answers[k]);

    return { answers, isReferral, serviceLabel: def.label, intakePreset: preset, freeText };
  });
}
