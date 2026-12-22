import "server-only";
import { writeDiagnostic } from "./monitor";
import { fmtTime } from "./visit-time";

// Email the organizer through Resend. Leave out names, contact details, visit
// notes, and location. Those stay in Admin.
async function sendAlert(subject: string, lines: string[]) {
  const key = process.env.RESEND_API_KEY, to = process.env.ALERT_EMAIL;
  if (!key || !to) return;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        // Resend's own sender can only reach the address on the Resend account.
        from: process.env.ALERT_FROM || "Bayfront Park Count <onboarding@resend.dev>",
        to: [to], subject,
        text: [...(host ? [`Open Admin: https://${host}/admin`, ""] : []), ...lines].join("\n"),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) return;
  } catch { /* Record every failure the same way. */ }
  await writeDiagnostic("alert_failed");
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function alertReport(report: {
  date: string; start: string; end: string; people: number; withDogs: number; dogs: number;
  photos: number; test: boolean;
}) {
  const day = new Date(`${report.date}T12:00:00Z`)
    .toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
  const counts = `${plural(report.people, "person", "people")}, ${report.withDogs} with dogs, ${plural(report.dogs, "dog")}`;
  return sendAlert(`${report.test ? "Test report" : "New report"}: ${counts}`, [
    `${day}, ${fmtTime(report.start)} – ${fmtTime(report.end)}`,
    counts,
    ...(report.photos ? [plural(report.photos, "photo")] : []),
  ]);
}

export function alertFeedback(category: string, message: string, reply: boolean) {
  return sendAlert(`New message: ${category}`, [
    ...(reply ? ["They left an email address for a reply. Find it in Admin.", ""] : []),
    // Quote every line so a message cannot pass for the alert's own text or link.
    "Message from a visitor:",
    ...message.split(/\r\n|[\r\n\u2028\u2029]/).map(line => "> " + line),
  ]);
}
