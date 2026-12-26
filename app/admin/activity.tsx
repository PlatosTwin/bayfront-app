import { useState } from "react";
import { ACTIONS, type Action, type ActionRow } from "@/lib/actions";
import { addDays, trimLeadingEmptyDays } from "@/lib/park";
import { plural, shortDate } from "@/lib/format";
import { Metrics, Period, Trend, pct } from "./charts";

export type Traffic = {
  day: string; qr: boolean; device: "phone" | "tablet" | "mobile" | "desktop" | "unknown"; os: string;
  visits: number; started: number; completed: number; reports: number;
};

const DEVICES: Record<Traffic["device"], string> = {
  phone: "Phone", tablet: "Tablet", mobile: "Phone or tablet", desktop: "Desktop", unknown: "Unknown",
};

function byDevice(rows: Traffic[]) {
  const groups = new Map<string, Traffic[]>();
  for (const row of rows) {
    const label = DEVICES[row.device] + (row.os === "unknown" ? "" : " · " + row.os);
    groups.set(label, [...(groups.get(label) ?? []), row]);
  }
  return [...groups].sort((a, b) => total(b[1], "visits") - total(a[1], "visits") || a[0].localeCompare(b[0]));
}

function total(rows: Traffic[], field: "visits" | "started" | "completed" | "reports") {
  return rows.reduce((sum, r) => sum + r[field], 0);
}

function Breakdown({ title, groups }: { title: string; groups: [string, Traffic[]][] }) {
  return <article className="card pane">
    <h2>{title}</h2>
    <div className="table-scroll" role="region" aria-label={title} tabIndex={0}>
      <table className="admin-table breakdown" aria-label={title}>
      <thead><tr><th>{title === "Devices" ? "Device" : "Source"}</th><th>Visits</th><th>With a save</th><th>Rate</th></tr></thead>
      <tbody>{groups.map(([label, rows]) => {
        const visits = total(rows, "visits"), saves = total(rows, "completed");
        return <tr key={label}><th scope="row">{label}</th><td>{visits}</td><td>{saves}</td><td>{pct(saves, visits)}</td></tr>;
      })}</tbody>
    </table></div>
    {!groups.length && <p className="fine-print">No visits recorded in this period.</p>}
  </article>;
}

function Actions({ rows, visits }: { rows: ActionRow[]; visits: number }) {
  const totals = new Map<Action, { visits: number; times: number }>();
  for (const row of rows) {
    const sum = totals.get(row.action) ?? { visits: 0, times: 0 };
    totals.set(row.action, { visits: sum.visits + row.visits, times: sum.times + row.times });
  }
  const sorted = [...totals].sort((a, b) => b[1].visits - a[1].visits || b[1].times - a[1].times);
  return <article className="card pane">
    <h2>What people did</h2>
    {sorted.length ? <div className="table-scroll" role="region" aria-label="What people did" tabIndex={0}>
      <table className="admin-table breakdown" aria-label="Actions by visit">
      <thead><tr><th>Action</th><th>Times</th><th>Visits</th><th>Share of visits</th></tr></thead>
      <tbody>{sorted.map(([action, sum]) => <tr key={action}>
        <th scope="row">{ACTIONS[action]}</th><td>{sum.times}</td><td>{sum.visits}</td><td>{pct(sum.visits, visits)}</td>
      </tr>)}</tbody>
    </table></div> : <p className="fine-print">No actions recorded in this period.</p>}
  </article>;
}

export function Activity({ rows, actions, today }: { rows: Traffic[]; actions: ActionRow[]; today: string }) {
  const [days, setDays] = useState(7);
  const from = addDays(today, 1 - days);
  const range = rows.filter(row => row.day >= from);
  const visits = total(range, "visits"), started = total(range, "started");
  const completed = total(range, "completed"), reports = total(range, "reports");
  const dailyVisits = Array.from({ length: days }, (_, i) => {
    const day = addDays(from, i);
    const daily = range.filter(r => r.day === day);
    return { day, value: total(daily, "visits"), subset: total(daily, "completed") };
  });
  const trend = trimLeadingEmptyDays(dailyVisits, day => day.value > 0);
  return <section className="admin-stack" aria-label="Site activity">
    <header className="pane-head">
      <h2>Site activity</h2>
      <Period name="Activity" days={days} change={setDays} />
    </header>
    <Metrics items={[
      ["Unique visits", visits, (visits - completed) + " without a saved count"],
      ["Started a count", started, (started - completed) + " started without saving"],
      ["Saved a count", completed, plural(reports, "report") + " saved"],
      ["Completion rate", pct(completed, visits), "Visits with at least one save"],
    ]} />
    {days > 1 && <article className="card pane">
      <header className="pane-head">
        <div><h2>Daily visits</h2><p>{shortDate(trend[0]?.day ?? from)} – {shortDate(today)}</p></div>
        <div className="trend-legend"><i /> All visits <i /> With a save</div>
      </header>
      {visits ? <Trend points={trend} unit="visits" /> : <p className="fine-print">No visits recorded in this period.</p>}
    </article>}
    <div className="split equal">
      <Breakdown title="How people arrived" groups={[
        ["QR sign", range.filter(r => r.qr)], ["Direct or other", range.filter(r => !r.qr)],
      ]} />
      <Breakdown title="Devices" groups={byDevice(range)} />
    </div>
    <Actions rows={actions.filter(row => row.day >= from)} visits={visits} />
    <p className="fine-print">A visit here means one browser tab using the site. After 30 minutes without activity, the same tab counts as a new visit. One visit can save several reports.
      Visits that saved only test reports are left out. Scans of older QR signs appear under Direct or other. Older visits may show “Phone or tablet” or no operating system.</p>
  </section>;
}
