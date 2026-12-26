import { useState } from "react";
import { DIAGNOSTICS, type HealthRow } from "@/lib/diagnostics";
import { addDays } from "@/lib/park";
import { Metrics, Period, parkFormat, parkTimestamp } from "./charts";

export type Health = {
  view: "health"; rows: HealthRow[]; checkedAt: string; latency: number;
};

function groupRows(rows: HealthRow[], key: (row: HealthRow) => string) {
  const groups = new Map<string, { count: number; first: string; last: string; items: HealthRow[] }>();
  for (const row of rows) {
    const name = key(row);
    const group = groups.get(name) ?? { count: 0, first: row.first, last: row.last, items: [] };
    group.count += row.count;
    if (row.first < group.first) group.first = row.first;
    if (row.last > group.last) group.last = row.last;
    group.items.push(row);
    groups.set(name, group);
  }
  return Array.from(groups.entries()).sort((a, b) => b[1].count - a[1].count || b[1].last.localeCompare(a[1].last));
}
const groups = [...new Set(Object.values(DIAGNOSTICS).map(d => d.group))].sort();
const dateTime = parkFormat({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit", second: "2-digit" });

export function HealthPanel({ data, refresh }: { data: Health & { today: string }; refresh: () => void }) {
  const [days, setDays] = useState(7);
  const [filter, setFilter] = useState("");
  const from = addDays(data.today, 1 - days);
  const range = data.rows.filter(r => r.day >= from);
  const sum = (...names: string[]) => range.reduce((n, r) => n + (names.includes(DIAGNOSTICS[r.code].group) ? r.count : 0), 0);
  const rows = groupRows(range.filter(r => !filter || DIAGNOSTICS[r.code].group === filter), r => r.code);

  return <section className="admin-stack" aria-label="System health">
    <header className="pane-head">
      <div><h2>System health</h2><p role="status">Database checked {parkTimestamp.format(new Date(data.checkedAt))}</p></div>
      <div className="filters">
        <button className="text-action" onClick={refresh}>Refresh</button>
        <Period days={days} name="Health" change={setDays} />
      </div>
    </header>
    <Metrics items={[
      ["Database", "Online", "Answered a test in " + (data.latency || "<1") + " ms"],
      ["Server errors", sum("Server"), "Includes times the bot check was down"],
      ["Form & photo issues", sum("Submissions", "Photos"), "Includes counts and photos the site refused"],
      ["Requests blocked", sum("Bots"), "Stopped by BotID, the bot check"],
    ]} />
    <article className="card pane">
      <header className="pane-head">
        <div><h2>Event history</h2><p>Expand a row for browser and operating system details.</p></div>
        <select className="admin-select" aria-label="Event group" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="">All groups</option>
          {groups.map(name => <option key={name}>{name}</option>)}
        </select>
      </header>
      {rows.length ? <div className="table-scroll" role="region" aria-label="Event history" tabIndex={0}>
        <div className="events">
          <div aria-hidden="true" className="event-line event-heading">
            <span>Event</span><span>Group</span><span>Count</span><span>First seen</span><span>Last seen</span>
          </div>
          {rows.map(([key, g]) => {
            const event = DIAGNOSTICS[g.items[0].code];
            return <details key={key}>
              <summary className="event-line">
                <b>{event.label}</b><span>{event.group}</span><b><span className="sr-only">Count </span>{g.count}</b>
                <span> <span className="sr-only">First seen </span>{dateTime.format(new Date(g.first))}</span>
                <span> <span className="sr-only">Last seen </span>{dateTime.format(new Date(g.last))}</span>
              </summary>
              <div className="event-details">
                <span>{event.source === "client" ? "Reported by browser" : "Recorded on server"}</span>
                {groupRows(g.items, r => r.browser + " · " + r.os).map(([platform, stats]) =>
                  <span key={platform}>{platform} <b>× {stats.count}</b></span>)}
              </div>
            </details>;
          })}
        </div>
      </div> : <p className="fine-print">No events recorded for this selection.</p>}
    </article>
    <p className="fine-print">Some problems are never recorded, for example while a phone is offline or the database is down. If one problem repeats quickly, some repeats aren’t counted.
      For each problem, the site saves only the type, browser, operating system, daily total, and first and last times. The site deletes these records after 30 days.</p>
  </section>;
}
