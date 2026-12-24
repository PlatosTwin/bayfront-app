import { useEffect, useState } from "react";
import { historyRefreshKey, trackAction } from "@/lib/browser-visit";
import { reportClientIssue } from "@/lib/client-errors";
import { COVERAGE_END, COVERAGE_GOAL, COVERAGE_START, type DailyCoverage } from "@/lib/coverage";
import { parkClock } from "@/lib/park";
import { fmtTime, minutes } from "@/lib/visit-time";
import { Icon } from "./icons";

type Slot = DailyCoverage["hours"][number];

function hourLabel(hour: number) {
  if (hour === 11) return "11 AM–noon";
  if (hour === 12) return "Noon–1 PM";
  return `${hour % 12}–${(hour + 1) % 12} ${hour < 12 ? "AM" : "PM"}`;
}

function reports(n: number) {
  return n === 1 ? "1 report" : `${n} reports`;
}

function CoverageHint({ slot }: { slot: Slot }) {
  const remaining = COVERAGE_GOAL - slot.minutes;
  const covered = remaining <= 0;
  return <a className="coverage-hint" data-covered={covered} href="#coverage" onClick={() => trackAction("coverage_open")}>
    <Icon name={covered ? "covered" : "clock"} size={25} />
    <span>
      <strong>{slot.reports ? reports(slot.reports) : "No reports yet"} for {hourLabel(slot.hour)}</strong>
      {covered ? "Another count is always welcome."
        : !slot.reports ? "At the park now? Your count would help."
        : `${slot.minutes} min covered. Another ${remaining} min would help.`}
    </span>
    <span className="sr-only">See today’s coverage</span>
    <Icon name="down" size={17} />
  </a>;
}

function CoverageSkeleton() {
  // Reserve the same space as the live board without guessing any report counts.
  const [hour] = useState(() => Math.floor(minutes(parkClock.format(new Date())) / 60));
  return <>
    <span className="sr-only" role="status">Loading today’s coverage…</span>
    <div aria-hidden="true">
      <div className="coverage-date skeleton"><span className="coverage-bar" /><span className="coverage-bar" /></div>
      <div className="coverage-bar coverage-summary skeleton" />
      {hour > COVERAGE_START && <div className="coverage-progress skeleton"><span /></div>}
    </div>
    <CoverageGoal />
    <ul aria-hidden="true">
      {Array.from({ length: COVERAGE_END - COVERAGE_START }, (_, i) => {
        const slot = COVERAGE_START + i;
        return <li key={slot} className={slot === hour ? "loading-hour" : undefined}>
          <span>{hourLabel(slot)}</span>
          <span className="coverage-bar skeleton" />
        </li>;
      })}
    </ul>
  </>;
}

function CoverageGoal() {
  return <p>An hour is covered after {COVERAGE_GOAL} minutes of observation. Overlapping minutes count once.</p>;
}

function CoverageResults({ data }: { data: DailyCoverage }) {
  const hour = Math.floor(data.minute / 60);
  const completed = data.hours.filter(slot => slot.hour < hour);
  const covered = completed.filter(slot => slot.minutes >= COVERAGE_GOAL).length;
  const date = new Date(data.today + "T12:00:00").toLocaleDateString("en-US", {
    weekday: "long", month: "short", day: "numeric",
  });
  return <>
    <div className="coverage-date"><time dateTime={data.today}>{date}</time>
      <span>{fmtTime(`${hour}:${data.minute % 60}`)} PT</span>
    </div>
    {completed.length ? <>
      <strong>{covered} of {completed.length} completed {completed.length === 1 ? "hour" : "hours"} covered</strong>
      <div className="coverage-progress" aria-hidden="true">
        {completed.map(slot => <span key={slot.hour} data-covered={slot.minutes >= COVERAGE_GOAL} />)}
      </div>
    </> : <strong>{hour < COVERAGE_START ? "Counting starts at 8 AM." : "The first hour is in progress."}</strong>}
    <CoverageGoal />
    <ul role="list">
      {data.hours.map(slot => {
        const now = slot.hour === hour;
        const future = slot.hour > hour;
        const full = slot.minutes >= COVERAGE_GOAL;
        const state = future ? "future" : full ? "covered" : slot.minutes || now ? "needed" : "missing";
        return <li key={slot.hour} data-state={state} aria-current={now ? "time" : undefined}>
          <span>{hourLabel(slot.hour)}{now && " · Now"}</span>
          <span>
            <Icon name={full ? "covered" : state === "missing" ? "unreported" : "clock"} size={17} />
            {future ? "Upcoming" : full ? reports(slot.reports)
              : slot.minutes ? `${reports(slot.reports)} · ${slot.minutes} min` : now ? "Count needed" : "No reports"}
            {full && <span className={now ? undefined : "sr-only"}> · Covered</span>}
          </span>
        </li>;
      })}
    </ul>
  </>;
}

function withinHours(minute: number) {
  return minute >= COVERAGE_START * 60 && minute < COVERAGE_END * 60;
}

export default function TodayCoverage({ hint = false }: { hint?: boolean }) {
  const [data, setData] = useState<DailyCoverage | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [reserveSpace] = useState(() => hint && withinHours(minutes(parkClock.format(new Date()))));

  useEffect(() => {
    let request: AbortController | undefined;
    let timer: number;
    function schedule(interval: number) {
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, interval - Date.now() % interval + 250);
    }
    function refresh() {
      request?.abort();
      window.clearTimeout(timer);
      if (document.hidden) return;
      // Follow Pacific hour boundaries, including midnight on a phone left open.
      schedule(60_000);
      request = new AbortController();
      const { signal } = request;
      fetch("/api/coverage", { cache: "no-store", signal })
        .then(res => res.ok ? res.json() : Promise.reject())
        .then((result: DailyCoverage) => {
          if (signal.aborted) return;
          // Use the server's park clock for the hint. Outside the window the
          // next possible change is on an hour boundary.
          if (hint && !withinHours(result.minute)) schedule(3_600_000);
          setFailed(false);
          setData(result);
        })
        .catch(() => {
          if (signal.aborted) return;
          setFailed(true);
          reportClientIssue("coverage_load");
        });
    }
    // A second tab can open before the server's ten-second undo window closes.
    let pending: number | undefined;
    function afterSave() {
      try {
        const wait = Number(localStorage.getItem(historyRefreshKey)) - Date.now();
        if (wait > 0 && wait <= 10_000) {
          window.clearTimeout(pending);
          pending = window.setTimeout(refresh, wait + 100);
        }
      } catch { /* Regular refresh still works without storage. */ }
    }
    refresh();
    afterSave();
    window.addEventListener("storage", afterSave);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      request?.abort();
      window.clearTimeout(timer);
      window.clearTimeout(pending);
      window.removeEventListener("storage", afterSave);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [attempt, hint]);

  if (failed) return hint ? null : <section className="card message">
    <h2 role="alert">Couldn’t load today’s coverage.</h2>
    <button className="btn primary" onClick={() => { setFailed(false); setData(null); setAttempt(n => n + 1); }}>Try again</button>
  </section>;
  if (!hint) return <div className="stack">
    <section className="card coverage-board" aria-labelledby="coverage-title">
      <h2 id="coverage-title">Today’s coverage</h2>
      {data ? <CoverageResults data={data} /> : <CoverageSkeleton />}
    </section>
    <a className="btn primary" href="#log" onClick={() => trackAction("log_open")}>Log a visit</a>
  </div>;
  if (!data) return reserveSpace ? <div className="coverage-placeholder" aria-hidden="true" /> : null;
  const current = data.hours.find(slot => slot.hour === Math.floor(data.minute / 60));
  return current ? <CoverageHint slot={current} /> : null;
}
