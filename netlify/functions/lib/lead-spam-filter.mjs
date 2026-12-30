/**
 * Scores lead submissions. Keywords, links, and speed are supporting signals:
 * no single one is enough to hold or discard a message.
 *
 * accept     → normal lead
 * quarantine → held in the protected review list
 * drop       → obvious automated spam
 */

export const QUARANTINE_SCORE = 5;
export const DROP_SCORE = 12;
const FAST_MS = 3000;

/** Hosts real customers use to share a property or photos. */
const ALLOWED_LINK_HOSTS = [
  "sparklean.co", "airbnb.com", "abnb.me", "vrbo.com", "booking.com", "zillow.com", "realtor.com",
  "redfin.com", "homes.com", "trulia.com", "loopnet.com", "apartments.com", "drive.google.com",
  "docs.google.com", "photos.google.com", "photos.app.goo.gl", "maps.google.com", "maps.app.goo.gl",
  "maps.apple.com", "dropbox.com", "icloud.com", "1drv.ms", "onedrive.live.com", "sharepoint.com",
  "box.com", "wetransfer.com", "we.tl",
];

const TLD = "com|net|org|io|ai|biz|info|xyz|online|agency|marketing|digital|ly|ru|click|finance|capital|loans|vip|icu";
const LINK_RE = new RegExp(
  `(?:https?:\\/\\/|www\\.)[^\\s<>"']+|\\b(?:[a-z0-9-]+\\.)+(?:${TLD})\\b(?:\\/[^\\s<>"']*)?`,
  "gi"
);

function hostOf(link) {
  const bare = link.replace(/^https?:\/\//i, "");
  return bare.split(/[/?#:]/)[0].toLowerCase().replace(/^www\./, "").replace(/[.,;)]+$/, "");
}

function findExternalLinks(text) {
  const withoutEmails = text.replace(/[^\s@]+@[^\s@]+\.[a-z]{2,}/gi, " ");
  const hosts = [];
  for (const m of withoutEmails.matchAll(LINK_RE)) {
    const raw = m[0];
    const explicit = /^(https?:\/\/|www\.)/i.test(raw);
    // Skip missing-space typos such as "kitchen.Net".
    if (!explicit && /\.[A-Z]/.test(raw.split("/")[0]) && raw !== raw.toUpperCase()) continue;
    const host = hostOf(raw);
    if (host && !ALLOWED_LINK_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) hosts.push(host);
  }
  return hosts;
}

// [label shown in the review list, points, pattern]. Every weight stays below QUARANTINE_SCORE.
const RULES = [
  ["Business financing pitch", 4, /\b(merchant cash advances?|mca (buyouts?|buy-outs?|debt|loans?|advances?|consolidation|relief|positions?|funding)|business (funding|loans?|financing|line of credit)|working capital|sba loans?|revenue[- ]based financing|invoice factoring|unsecured (business )?(funding|loans?|credit)|pre-?approved (funding|financing|business)|funding (options|solutions)|same[- ]day funding)\b/],
  ["Cash flow or debt wording", 2, /\b(cash ?flow|daily or weekly (withdrawals|payments)|lower (your|the) (monthly )?payments|debt (relief|consolidation|settlement)|credit repair)\b/],
  ["Asks if you qualify", 2, /\b(see if you(r business)? qualif(y|ies)|check your eligibility|you(r business)? (may|might) qualify)\b/],
  ["Payment processing pitch", 3, /\b(merchant services|credit card processing|payment processing|lower your processing)\b/],
  ["SEO pitch", 4, /\b(backlinks?|guest post(s|ing)?|link building|(first|1st|front) page (of|on) google|rank(ing)? (higher|#1|number one|on google)|google rankings?|search engine (optimi[sz]ation|rankings?)|seo (services?|audit|expert|strateg(y|ies)|packages?|campaigns?)|local seo)\b/],
  ["Mentions SEO", 1, /\bseo\b/],
  ["Marketing pitch", 3, /\b(digital marketing|marketing services|social media (management|marketing)|ppc|ad spend|google (my )?business profile|more (5|five)[- ]star reviews|online reputation|reputation management)\b/],
  ["Web design pitch", 3, /\b(web(site)? (design|redesign|development|designer|developer|audit|traffic)|(redesign|revamp|rebuild|improve|optimi[sz]e) your (web)?site|app development)\b/],
  ["Lead generation pitch", 4, /\b(lead generation|lead gen|(more|qualified|exclusive|guaranteed|generate|generating|get you|bring you|send you) (cleaning )?leads|(more|new) (customers|clients|bookings|jobs) (for|to) your|grow your (cleaning )?(business|company|revenue|sales)|(increase|boost|double|scale) your (revenue|sales|traffic|bookings|leads|business))\b/],
  ["Cold outreach pitch", 3, /\b(cold (email|calling|outreach)|appointment setting|b2b (leads|data|contacts|database)|email list|contact list of|email marketing)\b/],
  ["Staffing or software pitch", 3, /\b(virtual assistants?|offshore (team|staff|talent)|ai (receptionist|agent|chatbot|assistant|automation|voice)|chatbots?|white[- ]label|bookkeeping services|payroll services)\b/],
  ["Free trial or demo offer", 2, /\b(free (audit|trial|demo|analysis|mockup)|(book|schedule|set up) a (quick |short |brief )?demo|limited[- ]time offer)\b/],
  ["Offers to help businesses", 2, /\b(we|i) (help|work with|partner with|specialize in helping) (other |local |small |service |cleaning |home service )?(businesses|business owners|companies|cleaning companies|contractors)\b/],
  ["Sales wording", 1, /\b(we (offer|provide|specialize in) |our (agency|platform|software|solution|company helps))\b/],
  ["Talks about your business", 2, /\b(grow your|for your (business|cleaning)|your (competitors|online presence|google listing|cleaning (business|company))|businesses like yours|companies like yours)\b/],
  ["Offer to buy the business", 3, /\b((buy|acquire|acquiring|purchase|purchasing|invest in|investing in) your (business|company)|interested in (buying|acquiring|purchasing) (your|sparklean)|business valuation)\b/],
  ["Mass-outreach greeting", 4, /\b((team|folks|owner|people) (at|of)|hello|hi|hey|dear) (www\.)?sparklean\.co\b|\bquick (note|question|message) for the team at\b/],
  ["Generic opener", 2, /\b(dear (sir|madam|business owner|owner)|are you the (right person|decision maker)|who (handles|is in charge of|manages) your (marketing|website|advertising|seo|financing))\b/],
  ["Opt-out wording", 4, /\b(reply (with )?["']?(stop|remove|unsubscribe)["']?|to opt[- ]out|opt out (here|by)|remove you from (our|this|my) list|unsubscribe here|if you('d| would) (prefer|rather) not (to )?(hear from|receive (these|further|more|future)))\b/],
  ["Common spam topic", 4, /\b(online casino|viagra|cialis|crypto(currency)? (invest\w*|trading|signals?)|bitcoin|forex|binary options|escort service|make money online)\b/],
  ["Link markup", 4, /\[url=|<a\s+href=|\[link=/],
];

function normalize(text) {
  return String(text || "")
    .normalize("NFKC")
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * @returns {{ action: "accept"|"quarantine"|"drop", score: number, reasons: string[] }}
 */
export function screenLead({ text = [], names = [], elapsedMs = null, honeypot = false, unverified = false } = {}) {
  const body = normalize(text.filter((t) => typeof t === "string" && t).join(" | "));
  const lower = body.toLowerCase();
  const reasons = [];
  let score = 0;
  const add = (reason, points) => {
    reasons.push(reason);
    score += points;
  };

  const nameText = normalize(names.filter((n) => typeof n === "string").join(" "));
  if (/https?:\/\/|www\./i.test(nameText)) add("Link in the name field", 4);

  const links = findExternalLinks(body);
  if (links.length) add(links.length > 1 ? "Several outside links" : "Outside link", links.length > 1 ? 3 : 2);
  if (links.some((h) => /^(bit\.ly|tinyurl\.com|t\.me|wa\.me|cutt\.ly|rb\.gy|is\.gd)$/.test(h))) add("Shortened link", 1);

  for (const [reason, points, re] of RULES) if (re.test(lower)) add(reason, points);

  const fast = typeof elapsedMs === "number" && Number.isFinite(elapsedMs) && elapsedMs >= 0 && elapsedMs < FAST_MS;
  if (fast) add("Form completed unusually fast", 2);

  if (honeypot) return { action: "drop", score, reasons: ["Hidden trap field filled", ...reasons] };
  if (score >= DROP_SCORE && (fast || unverified)) return { action: "drop", score, reasons };
  if (unverified) return { action: "quarantine", score, reasons: ["Security check could not be completed", ...reasons] };
  return { action: score >= QUARANTINE_SCORE ? "quarantine" : "accept", score, reasons };
}
