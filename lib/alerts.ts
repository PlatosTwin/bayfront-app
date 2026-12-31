import "server-only";
import type { Query } from "./db";
import { dayTotals, typoNotes } from "./insights";
import { labelsFor } from "./records";
import { tally } from "./limits";
import { writeDiagnostic } from "./monitor";
import { LIMITS, parkClock, SITE_URL } from "./park";
import { fmtTime } from "./visit-time";
import { reportEmail, type ReportSummary } from "./report-email";

// Email the organizer through Resend. Leave out names, contact details, visit
// notes, and location. Those stay in Admin.
async function sendAlert(subject: string, record: string, lines: string[], html?: (admin: string) => string) {
  const key = process.env.RESEND_API_KEY, to = process.env.ALERT_EMAIL;
  if (!key || !to) return;
  const admin = `${SITE_URL}/admin?${record}`;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        // Resend's own sender can only reach the address on the Resend account.
        from: process.env.ALERT_FROM || "Bayfront Park Count <onboarding@resend.dev>",
        to: [to], subject,
        text: [`Open Admin: ${admin}`, "", ...lines].join("\n"),
        ...(html && { html: html(admin) }),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) return;
  } catch { /* Record every failure the same way. */ }
  await writeDiagnostic("alert_failed");
}

const configured = () => !!process.env.RESEND_API_KEY && !!process.env.ALERT_EMAIL;

// A flood of reports would use up the day's emails and bury the inbox. The first alert past
// a limit becomes one notice, and the rest are skipped. Everything is still in Admin.
async function withinLimit(q: Query) {
  const { alertsPerHour, alertsPerDay } = LIMITS;
  const hour = await tally(q, "alerts-hour", 3600);
  if (hour.used > alertsPerHour + 1) return false;
  const day = await tally(q, "alerts-day", 86_400);
  if (day.used > alertsPerDay + 1) return false;
  const daily = day.used > alertsPerDay;
  if (!daily && hour.used <= alertsPerHour) return true;
  const resume = parkClock.format((daily ? day : hour).ends);
  await writeDiagnostic("alert_limit");
  await sendAlert("Email alerts paused: many new reports and messages", "view=overview", [
    `You’ve had ${daily ? `${alertsPerDay} alerts in a day` : `${alertsPerHour} alerts in an hour`}, so alerts are paused until ${fmtTime(resume)} Pacific time${daily ? " tomorrow" : ""}.`,
    "Reports and messages sent during the pause are still in Admin, but you won’t get an email about them later.",
  ]);
  return false;
}

export async function alertReport(q: Query, report: ReportSummary) {
  if (!configured() || !await withinLimit(q)) return;
  // The report is already saved, so the day's totals include it. Send without them if this fails.
  const [totals, notes, labels] = await Promise.all([
    dayTotals(q, report.date).catch(() => null), typoNotes(q, report.id).catch(() => []),
    labelsFor(q, [report.id]),
  ]);
  const { subject, lines, html } = reportEmail({ ...report, id: labels[report.id] }, totals, notes);
  return sendAlert(subject, `report=${report.id}`, lines, html);
}

export async function alertFeedback(q: Query, id: string, category: string, message: string, reply: boolean) {
  if (!configured() || !await withinLimit(q)) return;
  return sendAlert(`New message #${id}: ${category}`, `feedback=${id}`, [
    ...(reply ? ["The visitor left an email address for a reply. The address is in Admin.", ""] : []),
    // Quote every line so a message cannot pass for the alert's own text or link.
    "Message from a visitor:",
    ...message.split(/\r\n|[\r\n\u2028\u2029]/).map(line => "> " + line),
  ]);
}
