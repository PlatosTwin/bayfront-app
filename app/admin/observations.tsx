import { useState } from "react";
import type { Overview, Coverage, Quality } from "@/lib/insights";
import { addDays, trimLeadingEmptyDays } from "@/lib/park";
import { Icon } from "../icons";
import { Metrics, Pages, Trend, parkTimestamp, shortDate, time, useChartKeys } from "./charts";

type OpenReport = { open: (id: string) => void };

export function OverviewPanel({ summary, open, inbox, unread, pending }: OpenReport & {
  summary: Overview; inbox: () => void; unread: number; pending: number;
}) {
  const { days, latest } = summary;
  const [metric, setMetric] = useState<"reports" | "people" | "withDogs" | "dogs">("reports");
  const observed = trimLeadingEmptyDays(days, day => day.reports > 0);
  const week = days.slice(7);
  const sum = (a: typeof days) => a.reduce((n, d) => n + d.reports, 0);
  const total = sum(week);
  const previous = sum(days.slice(0, 7));
  const peak = (key: "people" | "dogs") => week.reduce((a, b) => (a[key] ?? -1) > (b[key] ?? -1) ? a : b);
  const people = peak("people"), dogs = peak("dogs");
  const day = week[6];
  return <section className="admin-stack" aria-label="Overview">
    <Metrics items={[
      ["Reports today", day.reports, shortDate(day.day)],
      ["Last 7 days", total, previous + " in the previous 7 days"],
      ["Most people in one report", people.people ?? "—", total ? shortDate(people.day) + " · Last 7 days" : "No reports in 7 days"],
      ["Most dogs in one report", dogs.dogs ?? "—", total ? shortDate(dogs.day) + " · Last 7 days" : "No reports in 7 days"],
    ]} />
    <div className="split">
      <article className="card pane">
        <header className="pane-head">
          <div><h2>{metric === "reports" ? "Daily reports" : "Highest counts"}</h2><p>Last 14 days by visit date</p></div>
          <select className="admin-select" aria-label="Daily measure" value={metric}
            onChange={e => setMetric(e.target.value as typeof metric)}>
            <option value="reports">Reports</option>
            <option value="people">People</option>
            <option value="withDogs">People with dogs</option>
            <option value="dogs">Dogs</option>
          </select>
        </header>
        {observed.length
          ? <Trend points={observed.map(d => ({ day: d.day, value: d[metric] }))}
              unit={metric === "withDogs" ? "people with dogs" : metric} />
          : <p className="fine-print">No reports in the past 14 days.</p>}
        <p className="fine-print">
          {metric !== "reports" && "Each day shows the highest count for this category in a single report. "}
          Includes flagged reports and excludes tests.
        </p>
      </article>
      <div className="admin-stack">
        <article className="card pane">
          <h2>Latest submission</h2>
          {latest ? <>
            <p className="fine-print">{parkTimestamp.format(new Date(latest.created_at))}</p>
            <div className="snapshot">
              <span><Icon name="people" /> {latest.people} {latest.people === 1 ? "person" : "people"}</span>
              <span><Icon name="walker" /> {latest.people_with_dogs} with dogs</span>
              <span><Icon name="paw" /> {latest.dogs} {latest.dogs === 1 ? "dog" : "dogs"}</span>
            </div>
            <p className="fine-print">Visit on {shortDate(latest.visit_date)} · {time(latest.start_time)} – {time(latest.end_time)}</p>
            <button className="text-action" onClick={() => open(latest.id)}>View report #{latest.id} <span>→</span></button>
          </> : <p className="fine-print">Your first report will appear here.</p>}
        </article>
        <article className="card pane">
          <h2>Feedback</h2>
          <p className="fine-print">{unread} unread · {pending} unresolved</p>
          <button className="text-action" onClick={inbox}>Open inbox <span>→</span></button>
        </article>
      </div>
    </div>
  </section>;
}

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hourLabel = (h: number) => (h % 12 || 12) + (h < 12 || h === 24 ? " AM" : " PM");

export function CoveragePanel({ summary, today }: { summary: Coverage; today: string }) {
  const [all, setAll] = useState(false);
  const [detail, setDetail] = useState("");
  const hours = Array.from({ length: all ? 24 : 16 }, (_, i) => i + (all ? 0 : 6));
  const keys = useChartKeys(hours.length);
  const rows = [...summary.weekdays.slice(1), summary.weekdays[0]];
  const missing = rows.reduce((n, row) => n + hours.filter(h => !row.hours[h]).length, 0);
  return <section className="card pane" aria-label="Coverage">
    <header className="pane-head">
      <div>
        <h2>Observation coverage</h2>
        <p>{shortDate(addDays(today, -29))} – {shortDate(today)} · {summary.reports} {summary.reports === 1 ? "report" : "reports"} across {summary.daysCovered} of 30 days</p>
      </div>
      <select className="admin-select" aria-label="Hours shown" value={all ? "all" : "day"}
        onChange={e => { setAll(e.target.value === "all"); setDetail(""); keys.reset(); }}>
        <option value="day">6 AM – 10 PM</option><option value="all">All 24 hours</option>
      </select>
    </header>
    <div className="table-scroll">
      <table className="heat" onKeyDown={keys.navigate}>
        <caption className="sr-only">Dates with observations by hour. Use arrow keys to move between days and hours.</caption>
        <thead><tr><th scope="col">Day</th>{hours.map(h =>
          <th key={h} scope="col">{h % 12 || 12}<small>{h < 12 ? "AM" : "PM"}</small></th>)}</tr></thead>
        <tbody>{rows.map((row, i) => <tr key={row.weekday}>
          <th scope="row">{weekdays[row.weekday].slice(0, 3)}</th>
          {hours.map((h, j) => {
            const index = i * hours.length + j;
            const n = row.hours[h];
            const label = `${weekdays[row.weekday]}s, ${hourLabel(h)} – ${hourLabel(h + 1)} · ${n} of ${row.days} dates covered`;
            return <td key={h}><button aria-label={label} data-depth={Math.ceil(4 * n / row.days)} tabIndex={index === keys.stop ? 0 : -1}
              onFocus={e => { keys.focusCell(e.currentTarget, index); setDetail(label); }} onMouseEnter={() => setDetail(label)} onClick={() => setDetail(label)}>
              {n || "–"}</button></td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>
    {keys.showHelp && <p className="fine-print" aria-hidden="true">Use arrow keys to move between days and hours.</p>}
    <div className="heat-caption">
      <b>{detail || "Select an hour to see how often it was covered."}</b>
      <span>Fewer {[0, 1, 2, 3, 4].map(d => <i key={d} data-depth={d} />)} More</span>
    </div>
    <p className="fine-print">Each cell counts dates with an observation during that hour, even if several reports overlap.
      A dash means no observation. {missing} of the {hours.length * 7} time slots shown have no reports.</p>
  </section>;
}

const flags: Record<string, string> = { outside_park: "Outside radius", odd_hour: "Unusual time", large_count: "Large count" };
export function QualityPanel({ summary: q, open, page }: OpenReport & { summary: Quality; page: (n: number) => void }) {
  return <section className="admin-stack" aria-label="Data quality">
    <Metrics items={[
      ["Reports checked", q.reports, "Last 30 days · Tests excluded"],
      ["Flagged reports", q.flagged, q.large + " large · " + q.odd + " at unusual times"],
      ["Possible duplicates", q.duplicates, q.duplicateGroups + (q.duplicateGroups === 1 ? " matching group" : " matching groups")],
      ["Within park radius", q.inside, q.outside + " outside · " + q.unknown + " without location"],
    ]} />
    <article className="card pane">
      <header className="pane-head">
        <div><h2>Review queue</h2><p>{q.review} {q.review === 1 ? "report" : "reports"} to check · Last 30 days</p></div>
      </header>
      {!!q.review && <div className="table-scroll" role="region" aria-label="Review queue" tabIndex={0}>
        <table className="admin-table" aria-label="Reports to review">
          <thead><tr><th>Report</th><th>Visit</th><th>People</th><th>Dogs</th><th>Distance</th><th>Reason to check</th></tr></thead>
          <tbody>{q.rows.map(r => <tr key={r.id}>
            <th scope="row"><button className="text-action" onClick={() => open(r.id)}><span className="sr-only">View report </span>#{r.id} <span aria-hidden="true">→</span></button></th>
            <td>{shortDate(r.visit_date)} · {time(r.start_time)} – {time(r.end_time)}</td>
            <td>{r.people}</td><td>{r.dogs}</td><td>{r.distance_m === null ? "Not shared" : r.distance_m.toLocaleString() + " m"}</td>
            <td>{[...r.flags.map(f => flags[f] ?? "Flagged"), ...(r.matches > 1 ? [r.matches + " matching reports"] : [])].join(" · ")}</td>
          </tr>)}</tbody>
        </table>
      </div>}
      <Pages page={q.page} pages={q.pages} change={page} />
      <p className="fine-print">Possible duplicates have identical dates, times, and all three counts. The distance uses the shared device location at submission.
        Flags leave the original reports intact.</p>
    </article>
  </section>;
}
