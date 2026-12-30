/** Retries form submissions that have not reached Sparklean Office yet. */
import { REVIEW_URL, reviewKey, sendMail } from "./lib/lead-guard.mjs";
import { queuedLeadRows, retryOfficeLeads } from "./lib/office-leads.mjs";

const recover = () =>
  reviewKey()
    ? `See, retry, or remove undelivered leads here: ${REVIEW_URL}`
    : "To see and retry undelivered leads, set SPARKLEAN_REVIEW_KEY in Netlify and open " + REVIEW_URL;

export default async () => {
  const result = await retryOfficeLeads({
    alert: (count) =>
      sendMail({
        subject: `Sparklean: ${count} website ${count === 1 ? "lead has" : "leads have"} not reached Office`,
        text:
          `${count} website form ${count === 1 ? "submission is" : "submissions are"} still waiting to be added to Sparklean Office.\n\n` +
          `${recover()}\n\n` +
          "The website keeps retrying for up to 30 days. If this continues, check that Sparklean OS is running and that the shared leads secret matches on both sides.\n",
      }),
    // Carries the full request, in case the first notification email failed.
    finalNotice: (entry) =>
      sendMail({
        subject: "Sparklean: a website lead was not delivered to Office after 30 days",
        text:
          `This request from ${entry.payload.submitted_at} has not reached Sparklean Office, and automatic retries have stopped.\n` +
          `The website keeps it until someone retries or removes it. ${recover()}\n\n` +
          queuedLeadRows(entry.payload).map(([k, v]) => `${k}: ${v}`).join("\n") +
          `\n\nLead ID: ${entry.id}\n`,
      }),
  });
  if (result.waiting) console.log("[office-leads-retry]", result);
  return new Response(null, { status: 204 });
};

export const config = { schedule: "*/5 * * * *" };
