import { useEffect, useState } from "react";
import { historyRefreshKey, trackAction } from "@/lib/browser-visit";
import { reportClientIssue } from "@/lib/client-errors";
import { COVERAGE_END, COVERAGE_GOAL, COVERAGE_START, coveragePrompt, hourLabel, type DailyCoverage } from "@/lib/coverage";
import { fmtDate, plural } from "@/lib/format";
import { parkClock, parkToday } from "@/lib/park";
import { fmtTime, minutes } from "@/lib/visit-time";
import { Icon } from "./icons";

type Slot = DailyCoverage["hours"][number];

const reports = (n: number) => plural(n, "report");

const failedNote = { title: "Today’s coverage", text: "Can’t load it now. You can keep counting." };
const closedNote = { title: "Coverage runs 8 AM to 5 PM", text: "You can log a visit at any time." };
// The longest wording of each kind. Every hint holds room for all of them, so the
// form below stays put when the text changes or a refresh fails.
const longestHints = [
  { title: "No reports yet for 11 AM–noon", text: "At the park now? Your count would help." },
  { title: "10 reports for 11 AM–noon", text: "10 min covered. Another 10 min would help." },
  failedNote, closedNote,
];

function HintText({ title, text }: { title: string; text: string }) {
  return <span className="hint-text">
    {longestHints.map(hint => <span key={hint.title} className="hint-space" aria-hidden="true"><strong>{hint.title}</strong>{hint.text}</span>)}
    <span><strong>{title}</strong>{text}</span>
  </span>;
}

function HintLink({ title, text, covered, quiet }: { title: string; text: string; covered?: boolean; quiet?: boolean }) {
  return <a className="coverage-hint" data-covered={covered} data-quiet={quiet} href="#coverage" onClick={() => trackAction("coverage_open")}>
    <Icon name={covered ? "covered" : "clock"} size={25} />
    <HintText title={title} text={text} />
    <span className="sr-only">See today’s coverage</span>
    <Icon name="down" size={17} />
  </a>;
}

function CoverageHint({ slot, minute }: { slot: Slot; minute: number }) {
  return <HintLink covered={slot.minutes >= COVERAGE_GOAL} text={coveragePrompt(slot.minutes, minute)}
    title={`${slot.reports ? reports(slot.reports) : "No reports yet"} for ${hourLabel(slot.hour)}`} />;
}

const parkMinute = () => minutes(parkClock.format(new Date()));

function HintSkeleton() {
  const [minute] = useState(parkMinute);
  // Invisible sample text wraps like the real card, so the form below stays put.
  return <div className="coverage-hint coverage-hint-loading" aria-hidden="true">
    <Icon name="clock" size={25} />
    <span className="hint-text skeleton">
      {longestHints.map(hint => <span key={hint.title} className="hint-space"><strong>{hint.title}</strong>{hint.text}</span>)}
      <span>
        <strong><span>No reports yet for {hourLabel(Math.floor(minute / 60))}</span></strong>
        <span>{coveragePrompt(0, minute)}</span>
      </span>
    </span>
    <Icon name="down" size={17} />
  </div>;
}

function CoverageSkeleton() {
  // Reserve the same space as the live board without guessing any report counts.
  const [hour] = useState(() => Math.floor(parkMinute() / 60));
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

function CoverageResults({ data, stale }: { data: DailyCoverage; stale: boolean }) {
  const hour = Math.floor(data.minute / 60);
  const completed = data.hours.filter(slot => slot.hour < hour);
  const covered = completed.filter(slot => slot.minutes >= COVERAGE_GOAL).length;
  const date = fmtDate(data.today, { weekday: "long", month: "short", day: "numeric" });
  return <>
    <div className="coverage-date"><time dateTime={data.today}>{date}</time>
      <span role="status">{stale && "Couldn’t refresh · "}{fmtTime(`${hour}:${data.minute % 60}`)} PT</span>
    </div>
    {completed.length ? <>
      <strong>{covered} of {plural(completed.length, "completed hour")} covered</strong>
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

// Show the last response at once when moving between tabs, then refresh it.
let latest: { data: DailyCoverage; at: number } | undefined;

export default function TodayCoverage({ hint = false }: { hint?: boolean }) {
  const [data, setData] = useState(() => latest && Date.now() - latest.at < 60_000 ? latest.data : null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Once the hint is on screen it stays until the form closes. Someone may be counting below it.
  const [showHint, setShowHint] = useState(() => hint && withinHours(parkMinute()));
  const [hour, setHour] = useState(() => Math.floor(parkMinute() / 60));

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
      setHour(Math.floor(parkMinute() / 60));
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
          latest = { data: result, at: Date.now() };
          setData(result);
        })
        .catch(() => {
          if (signal.aborted) return;
          setFailed(true);
          // Older numbers from today are more useful than an error.
          if (latest?.data.today === parkToday()) setData(latest.data);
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
    function returned() {
      if (hint && withinHours(parkMinute())) setShowHint(true);
      refresh();
    }
    refresh();
    afterSave();
    window.addEventListener("storage", afterSave);
    document.addEventListener("visibilitychange", returned);
    return () => {
      request?.abort();
      window.clearTimeout(timer);
      window.clearTimeout(pending);
      window.removeEventListener("storage", afterSave);
      document.removeEventListener("visibilitychange", returned);
    };
  }, [attempt, hint]);

  if (failed && !data && !hint) return <section className="card message">
    <div role="alert"><h2>Couldn’t load today’s coverage.</h2></div>
    <button className="btn primary" onClick={() => { setFailed(false); setData(null); setAttempt(n => n + 1); }}>Try again</button>
  </section>;
  if (!hint) return <div className="stack">
    <section className="card coverage-board" aria-labelledby="coverage-title">
      <h2 id="coverage-title">Today’s coverage</h2>
      {data ? <CoverageResults data={data} stale={failed} /> : <CoverageSkeleton />}
    </section>
    <a className="btn primary" href="#log" onClick={() => trackAction("log_open")}>Log a visit</a>
  </div>;
  if (!showHint) return null;
  // A saved response can cover an hour that has already ended.
  if (failed && (!data || Math.floor(data.minute / 60) !== hour))
    return <HintLink quiet {...failedNote} />;
  if (!data) return <HintSkeleton />;
  const current = data.hours.find(slot => slot.hour === Math.floor(data.minute / 60));
  return current ? <CoverageHint slot={current} minute={data.minute} />
    : <HintLink quiet {...closedNote} />;
}
