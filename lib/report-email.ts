import { fmtTime } from "./visit-time";

export type ReportSummary = {
  date: string; start: string; end: string; people: number; withDogs: number; dogs: number;
  photos: boolean; details: boolean; test: boolean;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const sans = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const serif = "font-family:Georgia,'Times New Roman',serif";

// Mail apps ignore most CSS, so use tables and inline styles. Every value is a checked
// number, date, or time. Never add a visitor's own text here without escaping it.
export function reportEmail(r: ReportSummary) {
  const day = new Date(`${r.date}T12:00:00Z`)
    .toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  const time = `${fmtTime(r.start)} – ${fmtTime(r.end)}`;
  const counts = `${plural(r.people, "person", "people")}, ${r.withDogs} with dogs, ${plural(r.dogs, "dog")}`;
  const title = r.test ? "Test report" : "New report";
  const extras = [["Photos", r.photos], ["Other details", r.details]] as const;
  const yesNo = (value: boolean) => value ? "Yes" : "No";

  const stats = [[r.people, r.people === 1 ? "Person" : "People"], [r.withDogs, "With dogs"], [r.dogs, r.dogs === 1 ? "Dog" : "Dogs"]]
    .map(([n, label], i) => `<td width="33.33%" align="center" style="padding:18px 4px;${i ? "border-left:1px solid #d3e0d6;" : ""}">
<div style="${sans};font-size:32px;line-height:36px;font-weight:700;color:#103f32">${n}</div>
<div style="${sans};font-size:14px;line-height:20px;color:#52625d">${label}</div></td>`).join("");
  const rows = extras.map(([label, value]) => `<tr>
<td style="${sans};padding:13px 0;border-bottom:1px solid #dde2db;font-size:16px;line-height:22px;color:#152922">${label}</td>
<td align="right" style="${sans};padding:13px 0;border-bottom:1px solid #dde2db;font-size:16px;line-height:22px;font-weight:600;color:${value ? "#185844" : "#52625d"}">${yesNo(value)}</td></tr>`).join("");

  const html = (admin?: string) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f5f4ee">
<div style="display:none;max-height:0;overflow:hidden">${day}, ${time}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f4ee"><tr><td align="center" style="padding:20px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:460px;border-collapse:separate;background:#ffffff;border:1px solid #dde2db;border-radius:16px">
<tr><td bgcolor="#185844" style="${sans};padding:13px 22px;background:#185844;border-radius:15px 15px 0 0;font-size:14px;line-height:20px;font-weight:600;color:#ffffff">Bayfront Park Count &nbsp;·&nbsp; ${title}</td></tr>
<tr><td style="padding:22px 22px 8px">
<h1 style="${serif};margin:0;font-size:25px;line-height:31px;font-weight:700;color:#103f32">${day}</h1>
<p style="${sans};margin:4px 0 18px;font-size:17px;line-height:24px;color:#52625d">${time}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#e8f2eb" style="border-collapse:separate;background:#e8f2eb;border-radius:12px"><tr>${stats}</tr></table>
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px">${rows}</table>
${admin ? `<p style="margin:0"><a href="${admin}" style="${sans};display:block;padding:15px 0;font-size:16px;line-height:22px;font-weight:600;color:#185844;text-decoration:underline">Open Admin</a></p>` : ""}
</td></tr></table>
</td></tr></table></body></html>`;

  return {
    subject: `${title}: ${counts}`,
    lines: [`${day}, ${time}`, counts, ...extras.map(([label, value]) => `${label}: ${yesNo(value)}`)],
    html,
  };
}
