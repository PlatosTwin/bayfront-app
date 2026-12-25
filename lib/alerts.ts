import "server-only";
import type { Query } from "./db";
import { dayTotals } from "./insights";
import { writeDiagnostic } from "./monitor";
import { reportEmail, type ReportSummary } from "./report-email";

// Email the organizer through Resend. Leave out names, contact details, visit
// notes, and location. Those stay in Admin.
async function sendAlert(subject: string, record: string, lines: string[], html?: (admin?: string) => string) {
  const key = process.env.RESEND_API_KEY, to = process.env.ALERT_EMAIL;
  if (!key || !to) return;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const admin = host && `https://${host}/admin?${record}`;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        // Resend's own sender can only reach the address on the Resend account.
        from: process.env.ALERT_FROM || "Bayfront Park Count <onboarding@resend.dev>",
        to: [to], subject,
        text: [...(admin ? [`Open Admin: ${admin}`, ""] : []), ...lines].join("\n"),
        ...(html && { html: html(admin) }),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) return;
  } catch { /* Record every failure the same way. */ }
  await writeDiagnostic("alert_failed");
}

export async function alertReport(q: Query, report: ReportSummary) {
  if (!process.env.RESEND_API_KEY || !process.env.ALERT_EMAIL) return;
  // The report is already saved, so the day's totals include it. Send without them if this fails.
  const totals = await dayTotals(q, report.date).catch(() => null);
  const { subject, lines, html } = reportEmail(report, totals);
  return sendAlert(subject, `report=${report.id}`, lines, html);
}

export function alertFeedback(id: string, category: string, message: string, reply: boolean) {
  return sendAlert(`New message #${id}: ${category}`, `feedback=${id}`, [
    ...(reply ? ["They left an email address for a reply. Find it in Admin.", ""] : []),
    // Quote every line so a message cannot pass for the alert's own text or link.
    "Message from a visitor:",
    ...message.split(/\r\n|[\r\n\u2028\u2029]/).map(line => "> " + line),
  ]);
}
