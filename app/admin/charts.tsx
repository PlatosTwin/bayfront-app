import { useState, type KeyboardEvent, type ReactNode } from "react";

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

// Keep a single Tab stop in each plot, including the 7 × 24 coverage table.
export function useChartKeys(columns: number) {
  const [stop, setStop] = useState(0);
  const [showHelp, setShowHelp] = useState(false);
  function focusCell(button: HTMLButtonElement, index: number) {
    setStop(index);
    // Keep the hint in place on blur so the next click target doesn't move.
    if (button.matches(":focus-visible")) setShowHelp(true);
  }
  function navigate(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    const cells = Array.from(event.currentTarget.querySelectorAll("button"));
    const index = cells.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    const column = index % columns;
    let next = index;
    switch (event.key) {
      case "ArrowRight": if (column < columns - 1) next++; break;
      case "ArrowLeft": if (column > 0) next--; break;
      case "ArrowDown": if (cells.length === columns) return; next += columns; break;
      case "ArrowUp": if (cells.length === columns) return; next -= columns; break;
      case "Home": next -= column; break;
      case "End": next += columns - 1 - column; break;
      default: return;
    }
    event.preventDefault();
    cells[next]?.focus();
  }
  return { stop, reset: () => setStop(0), focusCell, navigate, showHelp };
}

// A shared scale keeps every day comparable. The darker segment is a subset of the total.
type Point = { day: string; value: number | null; subset?: number };
export function Trend({ points, unit }: { points: Point[]; unit: string }) {
  const [focus, setFocus] = useState<string>();
  const keys = useChartKeys(points.length);
  const stop = keys.stop < points.length ? keys.stop : 0;
  const max = Math.max(1, ...points.map(p => p.value ?? 0));
  const current = points.find(p => p.day === focus) || points[points.length - 1];
  const singular = unit === "people" ? "person" : unit === "people with dogs" ? "person with dogs" : unit.slice(0, -1);
  const describe = ({ day, value, subset }: Point) => [
    shortDate(day), value === null ? "No reports" : value.toLocaleString() + " " + (value === 1 ? singular : unit),
    subset === undefined ? null : subset + " with a save",
  ].filter(Boolean).join(" · ");
  return <div className="trend">
    <p className="trend-key">{describe(current)}</p>
    <div className="plot-scroll">
      <div className="plot" role="group" aria-label={`Daily ${unit}. Use Left and Right to move between dates.`}
        style={{ minWidth: points.length * 24 }} onMouseLeave={() => setFocus(undefined)} onKeyDown={keys.navigate}>
        {points.map((p, index) => {
          const date = new Date(p.day + "T12:00:00Z");
          return <button type="button" key={p.day} data-current={current === p} tabIndex={index === stop ? 0 : -1}
            onFocus={e => { keys.focusCell(e.currentTarget, index); setFocus(p.day); }} onBlur={() => setFocus(undefined)}
            onMouseEnter={() => setFocus(p.day)} onClick={() => setFocus(p.day)}>
            <span className="sr-only">{weekday.format(date)}, {describe(p)}</span>
            <span className="column" aria-hidden="true">
              <b>{p.value ?? "–"}</b>
              <span className={p.subset === undefined ? "plot-bar" : "plot-bar with-subset"}
                style={{ height: ((p.value ?? 0) / max * 100) + "%" }}>
                {p.subset !== undefined && <i style={{ height: (p.subset / (p.value || 1) * 100) + "%" }} />}
              </span>
            </span>
            <span aria-hidden="true">{points.length > 14 ? date.getUTCDate() : weekday.format(date)}</span>
            {points.length <= 14 && <small aria-hidden="true">{index === 0 || date.getUTCDate() === 1 ? shortDate(p.day) : date.getUTCDate()}</small>}
          </button>;
        })}
      </div>
    </div>
    {keys.showHelp && <p className="fine-print" aria-hidden="true">Use Left and Right to move between dates.</p>}
  </div>;
}
