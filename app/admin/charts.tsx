import { useState, type ReactNode } from "react";

const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { ...options, timeZone: "America/Los_Angeles" });
const monthDay = format({ month: "short", day: "numeric" });
const weekday = format({ weekday: "short" });
export const parkTimestamp = format({ month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
export const parkDate = format({ month: "short", day: "numeric", year: "numeric" });
export function shortDate(date: string) { return monthDay.format(new Date(date + "T12:00:00Z")); }
export function time(value: string) {
  const hour = Number(value.slice(0, 2));
  return `${hour % 12 || 12}:${value.slice(3, 5)} ${hour < 12 ? "AM" : "PM"}`;
}
export function pct(n: number, total: number) { return total ? Math.round(100 * n / total) + "%" : "—"; }

export function Period({ days, change, name }: { days: number; change: (n: number) => void; name: string }) {
  return <select className="admin-select" aria-label={name + " period"} value={days} onChange={e => change(Number(e.target.value))}>
    <option value={1}>Today</option><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option>
  </select>;
}

export function Pages({ page, pages, change }: { page: number; pages: number; change: (n: number) => void }) {
  if (pages <= 1) return null;
  return <nav className="record-pages" aria-label="Pages">
    <button className="btn" disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button>
    Page {page} of {pages}
    <button className="btn" disabled={page >= pages} onClick={() => change(page + 1)}>Next</button>
  </nav>;
}

export function Metrics({ items }: { items: [string, ReactNode, ReactNode][] }) {
  return <dl className="card admin-metrics">{items.map(([label, value, hint]) =>
    <div key={label}><dt>{label}</dt><dd>{value}<small>{hint}</small></dd></div>)}</dl>;
}

// A shared scale keeps every day comparable. The darker segment is a subset of the total.
type Point = { day: string; value: number | null; subset?: number };
export function Trend({ points, unit }: { points: Point[]; unit: string }) {
  const [focus, setFocus] = useState<string>();
  const max = Math.max(1, ...points.map(p => p.value ?? 0));
  const current = points.find(p => p.day === focus) || points[points.length - 1];
  const describe = ({ day, value, subset }: Point) => [
    shortDate(day), value === null ? "No reports" : value.toLocaleString() + " " + (value === 1 ? (unit === "people" ? "person" : unit.slice(0, -1)) : unit),
    subset === undefined ? null : subset + " with a save",
  ].filter(Boolean).join(" · ");
  return <div className="trend">
    <p className="trend-key">{describe(current)}</p>
    <div className="plot-scroll">
      <div className="plot" style={{ minWidth: points.length * 24 }} onMouseLeave={() => setFocus(undefined)}>
        {points.map((p, index) => {
          const date = new Date(p.day + "T12:00:00Z");
          return <button type="button" key={p.day} aria-label={describe(p)} data-current={current === p}
            onFocus={() => setFocus(p.day)} onBlur={() => setFocus(undefined)}
            onMouseEnter={() => setFocus(p.day)} onClick={() => setFocus(p.day)}>
            <span className="column">
              <b>{p.value ?? "–"}</b>
              <span className={p.subset === undefined ? "plot-bar" : "plot-bar with-subset"}
                style={{ height: ((p.value ?? 0) / max * 100) + "%" }}>
                {p.subset !== undefined && <i style={{ height: (p.subset / (p.value || 1) * 100) + "%" }} />}
              </span>
            </span>
            <span>{points.length > 14 ? date.getUTCDate() : weekday.format(date)}</span>
            {points.length <= 14 && <small>{index === 0 || date.getUTCDate() === 1 ? shortDate(p.day) : date.getUTCDate()}</small>}
          </button>;
        })}
      </div>
    </div>
  </div>;
}
