import { fmtDate, plural } from "./format";
import type { DayTotals } from "./insights";
import { fmtRange } from "./visit-time";

export type ReportSummary = {
  id: string; date: string; today: boolean; start: string; end: string; people: number; withDogs: number; dogs: number;
  // Whether each optional part was filled in, never what it says.
  has: Record<"photos" | "notes" | "name" | "email" | "phone" | "location", boolean>; test: boolean;
  held: boolean; // Too large to count toward the daily highs without approval.
};

const sans = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const serif = "font-family:Georgia,'Times New Roman',serif";

// Mail apps ignore most CSS, so use tables and inline styles. Gmail on an iPhone leaves
// about 325px for the message, so keep the date and each label on one line at that width. Every value is a checked
// number, date, or time. Never add a visitor's own text here without escaping it.
export function reportEmail(r: ReportSummary, totals: DayTotals | null, typos: string[] = []) {
  const date = (weekday: "long" | "short") => fmtDate(r.date, { weekday, month: "short", day: "numeric" });
  const day = date("long");
  const time = fmtRange(r.start, r.end);
  const counts = `${plural(r.people, "person", "people")}, ${r.withDogs} with dogs, ${plural(r.dogs, "dog")}`;
  const title = `${r.test ? "Test report" : "New report"} #${r.id}`;
  const extras = [["Photos", r.has.photos], ["Notes", r.has.notes], ["Name", r.has.name],
    ["Email", r.has.email], ["Phone", r.has.phone], ["Location", r.has.location]] as const;
  const yesNo = (value: boolean) => value ? "Yes" : "No";

  // Reports can count the same people, so a day shows its peaks. Adding the counts would inflate them.
  const heading = r.today ? "So far today" : `Reports for ${date("short")}`;
  const testNote = "Test reports are not included.";
  const heldNote = "This count stays out of the highest counts until you approve it.";
  // Built from checked numbers and IDs, like everything else here.
  const typoNotes = typos.length ? [...typos, "These counts could still be right. The app didn’t change any counts."] : [];
  const peak = (n: number | null) => n ?? "–";

  // Leave more room for the middle label, especially "Peak people" on a phone.
  const stats = (items: (string | number)[][]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
${items.map(([n, label], i) => `<td width="${i === 1 ? 38 : 31}%" align="center" valign="top" style="${sans};${i ? "border-left:1px solid #c5cfc8" : ""}">
<div style="font-size:30px;line-height:34px;font-weight:700;font-variant-numeric:tabular-nums;color:#103f32">${n}</div>
<div style="padding-top:5px;font-size:14px;line-height:20px;white-space:nowrap;color:#52625d">${label}</div></td>`).join("")}
</tr></table>`;
  const section = totals ? `<tr><td align="center" bgcolor="#e8f2eb" style="padding:22px 8px 24px;background:#e8f2eb;border-radius:0 0 16px 16px">
<h2 style="${serif};margin:0 0 20px;font-size:${r.today ? 21 : 20}px;line-height:28px;font-weight:700;color:#103f32">${heading}</h2>
${stats([
    [totals.reports, totals.reports === 1 ? "Report" : "Reports"], [peak(totals.people), "Peak people"], [peak(totals.dogs), "Peak dogs"],
  ])}
${r.test ? `<p style="${sans};margin:20px 0 0;font-size:14px;line-height:20px;color:#52625d">${testNote}</p>` : ""}</td></tr>` : "";

  const detail = ([label, value]: typeof extras[number], right: boolean) => `<td width="50%" style="padding:10px 0;border-top:1px solid #dde2db">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="left" style="${sans};${right ? "padding-left:14px;border-left:1px solid #dde2db;" : ""}font-size:15px;line-height:22px;color:#152922">${label}</td>
<td align="right" style="${sans};padding-right:${right ? 0 : 14}px;font-size:15px;line-height:22px;${value ? "font-weight:700;color:#185844" : "color:#52625d"}">${yesNo(value)}</td>
</tr></table></td>`;
  const rows = [0, 2, 4].map(i => `<tr>${detail(extras[i], false)}${detail(extras[i + 1], true)}</tr>`).join("");

  const html = (admin: string) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f5f4ee;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden">${day}, ${time}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f4ee"><tr><td align="center" style="padding:12px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:460px;border-collapse:separate">
<tr><td bgcolor="#185844" style="padding:15px 16px;background:#185844;border-radius:${totals ? "16px 16px 0 0" : "16px"}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="left" style="${sans};font-size:15px;line-height:22px;font-weight:700;color:#ffffff">Bayfront Park Count</td>
<td align="right" style="${sans};font-size:14px;line-height:22px;color:#e8f2eb">${title}</td>
</tr></table></td></tr>
${section}
<tr><td style="padding-top:12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="border-collapse:separate;background:#ffffff;border:1px solid #dde2db;border-radius:16px">
<tr><td align="center" style="padding:24px 8px">
<p style="${sans};margin:0 0 8px;font-size:14px;line-height:20px;font-weight:600;letter-spacing:1px;text-transform:uppercase;color:#185844">This report</p>
<h1 style="${serif};margin:0;font-size:23px;line-height:30px;font-weight:700;color:#103f32">${day}</h1>
<p style="${sans};margin:6px 0 24px;font-size:17px;line-height:24px;font-variant-numeric:tabular-nums;color:#52625d">${time}</p>
${[...(r.held ? [heldNote] : []), ...typoNotes].map((note, i, all) =>
    `<p style="${sans};margin:0 8px ${i < all.length - 1 ? 8 : 24}px;font-size:15px;line-height:22px;color:#152922">${note}</p>`).join("")}
${stats([
    [r.people, r.people === 1 ? "Person" : "People"], [r.withDogs, "With dogs"], [r.dogs, r.dogs === 1 ? "Dog" : "Dogs"],
  ])}
</td></tr>
<tr><td style="padding:0 16px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rows}</table>
<p style="margin:10px 0 4px"><a href="${admin}" style="${sans};display:block;padding:13px 0;background:#185844;border-radius:10px;text-align:center;font-size:16px;line-height:22px;font-weight:600;color:#ffffff;text-decoration:none">Open report #${r.id}</a></p>
</td></tr></table>
</td></tr></table>
</td></tr></table></body></html>`;

  return {
    subject: `${title}: ${counts}`,
    lines: [
      ...(totals ? [`${heading}: ${plural(totals.reports, "report")}, peak people ${peak(totals.people)}, peak dogs ${peak(totals.dogs)}`,
        ...(r.test ? [testNote] : []), ""] : []),
      `${day}, ${time}`, counts, ...(r.held ? [heldNote] : []), ...typoNotes, ...extras.map(([label, value]) => `${label}: ${yesNo(value)}`),
    ],
    html,
  };
}
