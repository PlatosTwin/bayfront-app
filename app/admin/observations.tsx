import { useState, type ReactNode } from "react";
import type { Overview, Coverage, Quality } from "@/lib/insights";
import { addDays, LIMITS, trimLeadingEmptyDays } from "@/lib/park";
import { Icon } from "../icons";
import { plural, shortDate } from "@/lib/format";
import type { ReportSort } from "@/lib/report-sort";
import { fmtRange } from "@/lib/visit-time";
import { Metrics, Pages, Trend, parkTimestamp, useChartKeys } from "./charts";

type OpenReport = { open: (id: string) => void };

export function OverviewPanel({ summary, open, openDay, inbox, unread, pending }: OpenReport & {
  summary: Overview; inbox: () => void; openDay: (day: string, sort: ReportSort) => void; unread: number; pending: number;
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
              unit={metric === "withDogs" ? "people with dogs" : metric}
              open={day => openDay(day, { column: metric === "reports" ? "date" : metric, direction: "desc" })} />
          : <p className="fine-print">No reports in the past 14 days.</p>}
        <p className="fine-print">
          {metric !== "reports" && "Each day shows the highest number in any one report. "}
          The chart includes flagged reports and leaves out tests. Select a day to see its reports.
        </p>
      </article>
      <div className="admin-stack">
        <article className="card pane">
          <h2>Latest submission</h2>
          {latest ? <>
            <p className="fine-print">{parkTimestamp.format(new Date(latest.created_at))}</p>
            <div className="snapshot">
              <span><Icon name="people" /> {plural(latest.people, "person", "people")}</span>
              <span><Icon name="walker" /> {latest.people_with_dogs} with dogs</span>
              <span><Icon name="paw" /> {plural(latest.dogs, "dog")}</span>
            </div>
            <p className="fine-print">Visit on {shortDate(latest.visit_date)} · {fmtRange(latest.start_time, latest.end_time)}</p>
            <button className="text-action" onClick={() => open(latest.id)}>View report #{latest.label} <span>→</span></button>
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
        <p>{shortDate(addDays(today, -29))} – {shortDate(today)} · {plural(summary.reports, "report")} across {summary.daysCovered} of 30 days</p>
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
    <p className="fine-print">Each number is how many dates had a report during that hour. Several reports on the same date count once.
      A dash means no date had a report. {missing} of the {hours.length * 7} time slots shown have no reports.</p>
  </section>;
}

export function QualityPanel({ summary: q, queue, change, page, children }: {
  summary: Quality; queue: string; change: (queue: string) => void; page: (n: number) => void; children: ReactNode;
}) {
  return <section className="admin-stack" aria-label="Data quality">
    <Metrics items={[
      ["All reports", q.reports, "Last 30 days · Tests excluded"],
      ["Automatic flags", q.flagged, `${q.large} large · ${q.odd} at unusual times · ${plural(q.typos, "possible typing mistake")} · ${q.oldPhotos} with an older photo`],
      ["Possible duplicates", q.duplicates, plural(q.duplicateGroups, "matching group")],
      ["Inside the park", q.inside, q.outside + " outside · " + q.unknown + " without location"],
    ]} />
    <header className="pane-head">
      <div><h2>Review queue</h2><p role="status">{plural(q.review, "report")} to check · {q.checked} checked · Last 30 days</p></div>
      <select className="admin-select" aria-label="Queue" value={queue} onChange={e => change(e.target.value)}>
        <option value="open">To check</option><option value="checked">Checked</option>
      </select>
    </header>
    {q.rows.length ? children : <p className="card fine-print">
      {queue === "checked" ? "Reports you mark as checked appear here." : "Nothing left to check."}</p>}
    <Pages page={q.page} pages={q.pages} change={page} />
    <p className="fine-print">Possible duplicates are reports with the same date, times and all three counts. Inside and outside compare the location someone shared with the park’s boundary on Marin County’s map.
      A possible typing mistake has more than {LIMITS.dogsPerPerson} dogs for each person with dogs, or has no dogs while another report counted at least {LIMITS.missedDogs} at the same time.
      An older photo has a date before the day of the visit. The camera’s clock could be wrong.
      Checking or flagging a report doesn’t change the counts. Editing a checked report puts the report back in the queue.</p>
  </section>;
}
