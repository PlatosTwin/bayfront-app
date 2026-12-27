import { useEffect, useRef, useState } from "react";
import { trackAction, undoTimeLeft } from "@/lib/browser-visit";
import { reportClientIssue } from "@/lib/client-errors";
import type { Conditions } from "@/lib/conditions";
import type { Counts } from "@/lib/counter";
import { hasFocusRing } from "@/lib/focus-ring";
import { fmtDate, plural, shortDate } from "@/lib/format";
import { addDays, LIMITS, parkToday, trimLeadingEmptyDays, visitDuration } from "@/lib/park";
import { fmtRange, minutes } from "@/lib/visit-time";
import { FeedbackDialog, type ReviewTarget } from "./feedback";
import { Icon } from "./icons";
import { Loading } from "./loading-card";
import { ReportHint } from "./report-hint";
import { VisitConditions, WeatherSources } from "./visit-conditions";
import { PhotoGrid } from "./visit-photos";

type Entry = { reportId: string; start: string; end: string; hasLocation: boolean; photos: string[]; qualityFlagged: boolean; awaitingReview?: boolean } & Partial<Counts> & Partial<Conditions>;
type Day = { date: string; reports: number; peakPeople?: number; peakPeopleWithDogs?: number; peakDogs?: number; entries: Entry[] };
export type DaysResponse = { today: string; from: string; days: Day[] };

// Most visits fall in daylight. Show the whole day only when one falls outside these hours.
const daylight = { from: 6 * 60, to: 22 * 60, labels: ["6 AM", "10 AM", "2 PM", "6 PM", "10 PM"] };
const wholeDay = { from: 0, to: 24 * 60, labels: ["12 AM", "6 AM", "Noon", "6 PM", "12 AM"] };
const metrics = {
  peakPeople: { label: "People", field: "people", icon: "people", action: "chart_people" },
  peakPeopleWithDogs: { label: "People with dogs", field: "peopleWithDogs", icon: "walker", action: "chart_people_with_dogs" },
  peakDogs: { label: "Dogs", field: "dogs", icon: "paw", action: "chart_dogs" },
} as const;
type Metric = keyof typeof metrics;

function peakLabel(count: number, metric: Metric) {
  if (metric === "peakDogs") return plural(count, "dog");
  const people = plural(count, "person", "people");
  return metric === "peakPeopleWithDogs" ? people + " with dogs" : people;
}

function durationLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} hr${rest ? ` ${rest} min` : ""}`;
}

// Show the last response at once when returning to this tab, then refresh it.
let latest: DaysResponse | undefined;

export default function PastDays({ pending }: { pending: boolean }) {
  const [data, setData] = useState(() => latest?.today === parkToday() ? latest : null);
  const [error, setError] = useState<string | null>(null);
  const [metric, setMetric] = useState<Metric>("peakPeople");
  const [selected, setSelected] = useState<string | null>(null);
  // Days closed in the full list. A day chosen in the chart always starts open.
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [selectedClosed, setSelectedClosed] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const [report, setReport] = useState<ReviewTarget | null>(null);
  const reviewDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (report && !reviewDialog.current?.open) reviewDialog.current?.showModal();
  }, [report]);

  function openReview(target: ReviewTarget) {
    trackAction("feedback_open");
    setReport(target);
  }

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const remaining = undoTimeLeft();
    if (!remaining) return;
    const timer = window.setTimeout(() => setAttempt(n => n + 1), remaining);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const request = new AbortController();
    const opened = parkToday();
    let failed = false;
    fetch("/api/days?days=30", { cache: "no-store", signal: request.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((j: DaysResponse) => {
        if (request.signal.aborted) return;
        setError(null);
        latest = j;
        setData(j);
        setSelected(date => date && date >= addDays(j.today, -13) ? date : null);
      })
      .catch(() => {
        if (request.signal.aborted) return;
        failed = true;
        reportClientIssue("past_days_load");
        setError("Couldn’t load past days.");
      });
    // A tab left open overnight needs a fresh response with yesterday’s counts.
    // After a failed refresh, keep trying.
    const refresh = () => {
      if (!document.hidden && (failed || parkToday() !== opened)) setAttempt(n => n + 1);
    };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      request.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
    // Refresh when a save finishes. Keep the chosen day, group and any open dialog.
  }, [attempt, pending]);

  const retry = () => {
    trackAction("past_retry");
    setError(null);
    setAttempt((n) => n + 1);
  };

  if (error && !data) {
    return (
      <section className="card message">
        <div role="alert"><h2>{error}</h2></div>
        <button className="btn primary" onClick={retry}>Try again</button>
      </section>
    );
  }

  if (!data) return <Loading history />;

  if (!data.days.length) {
    return (
      <section className="card message">
        <div className="badge"><Icon name="chart" size={28} /></div>
        <h2>No recent counts</h2>
        <p>No one has logged a visit in the last 30 days.</p>
        <a className="btn primary" href="#log" onClick={() => trackAction("log_open")}>Log a visit</a>
      </section>
    );
  }

  const flagged = data.days.some(day => day.entries.some(entry => entry.qualityFlagged));
  const severalDays = !selected && data.days.length > 1;
  const anyOpen = data.days.some(day => !closed.has(day.date));

  function select(date: string | null) {
    setSelected(date);
    setSelectedClosed(false);
    setAnnouncement("");
  }

  function toggleDay(date: string) {
    trackAction("day_toggle");
    setAnnouncement("");
    if (selected) return setSelectedClosed(!selectedClosed);
    const next = new Set(closed);
    if (!next.delete(date)) next.add(date);
    setClosed(next);
  }

  function toggleAll() {
    trackAction("all_days_toggle");
    setClosed(new Set(anyOpen ? data?.days.map(day => day.date) : []));
    setAnnouncement(anyOpen ? "All days collapsed" : "All days expanded");
  }

  return (
    <>
      <Chart data={data} retry={error ? retry : undefined} metric={metric} setMetric={setMetric} selected={selected} select={select} />
      {(flagged || severalDays) && (
        <div className="days-bar">
          {flagged && (
            <p className="count-note flag-legend">
              <Icon name="flagFilled" size={16} /> A red flag means an organizer thinks the report may be inaccurate.
            </p>
          )}
          {severalDays && (
            <button type="button" aria-label={anyOpen ? "Collapse all days" : "Expand all days"} onClick={toggleAll}>
              {/* Both labels take up space, so the row stays still when they swap. */}
              <span>
                <span className={anyOpen ? undefined : "unused"}>Collapse all</span>
                <span className={anyOpen ? "unused" : undefined}>Expand all</span>
              </span>
              <Icon name={anyOpen ? "collapse" : "expand"} size={17} />
            </button>
          )}
          <span className="sr-only" role="status">{announcement}</span>
        </div>
      )}
      {data.days.filter(day => !selected || day.date === selected).map((d) => (
        <DayCard key={selected ? "selected-" + d.date : d.date} day={d} today={data.today} metric={metric}
          selected={!!selected} collapsed={selected ? selectedClosed : closed.has(d.date)} toggle={() => toggleDay(d.date)}
          openReview={openReview} />
      ))}
      <WeatherSources />
      {report && <FeedbackDialog dialog={reviewDialog} report={report} onClose={() => setReport(null)} />}
    </>
  );
}

function Chart({ data, retry, metric, setMetric, selected, select }: {
  data: DaysResponse; retry?: () => void; metric: Metric; setMetric: (metric: Metric) => void;
  selected: string | null; select: (date: string | null) => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const changeMetric = (next: Metric) => {
    if (next !== metric) trackAction(metrics[next].action);
    setMetric(next);
  };
  const byDate = new Map(data.days.map(d => [d.date, d]));
  const windowDates = Array.from({ length: 14 }, (_, i) => addDays(data.today, i - 13));
  const dates = trimLeadingEmptyDays(windowDates, date => byDate.has(date));
  const max = Math.max(1, ...dates.map(d => byDate.get(d)?.[metric] ?? 0));
  const reports = dates.reduce((sum, d) => sum + (byDate.get(d)?.reports ?? 0), 0);
  const active = byDate.get(preview ?? selected ?? "");
  const activeCount = active?.[metric];
  const peak = activeCount == null ? undefined : active?.entries.find(entry =>
    !entry.awaitingReview && entry[metrics[metric].field] === activeCount);

  return (
    <section className="card chart-card">
      <div className="chart-head">
        <div>
          <h2>Highest counts</h2>
          <p className="hint" role="status">{retry
            ? <>Couldn’t refresh. <button type="button" className="refresh-retry" onClick={retry}>Try again</button></>
            : "Highest number in any one report each day"}</p>
        </div>
        <div className="metrics" role="group" aria-label="Show highest counts for">
          {(Object.keys(metrics) as Metric[]).map(key => (
            <button key={key} aria-pressed={metric === key} onClick={() => changeMetric(key)}>{metrics[key].label}</button>
          ))}
        </div>
      </div>
      {reports ? (
        <div className="chart-scroll">
          <ul className="chart" role="list" aria-label={`Most ${metrics[metric].label.toLowerCase()}`}
            style={{ minWidth: `calc(${dates.length} * max(24px, 1.95em))` }}
            onPointerLeave={() => setPreview(null)}
            onKeyDown={e => {
              if (e.key === "Escape") {
                setPreview(null);
                select(null);
              }
              if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
              e.preventDefault();
              const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
              const i = buttons.indexOf(e.target as HTMLButtonElement);
              const next = e.key === "Home" ? 0 : e.key === "End" ? buttons.length - 1 : i + (e.key === "ArrowRight" ? 1 : -1);
              buttons[next]?.focus();
            }}>
            {dates.map(date => {
              const day = byDate.get(date);
              const count = day?.[metric];
              // A past day has no high while its only counts await review.
              const waiting = day && count == null && date !== data.today;
              const label = !day ? "No reports" : waiting ? `${plural(day.reports, "report")}, awaiting review` : count == null
                ? `${plural(day.reports, "report")} submitted, counts after midnight Pacific time`
                : `${peakLabel(count, metric)}, ${plural(day.reports, "report")}`;
              return (
                <li key={date} onPointerEnter={e => {
                  if (e.pointerType === "mouse") setPreview(day ? date : null);
                }}>
                  <button type="button" disabled={!day} aria-pressed={date === selected}
                    id={`peak-${date}`}
                    className={active?.date === date ? "highlight" : undefined}
                    onFocus={e => { if (hasFocusRing(e.currentTarget)) setPreview(date); }}
                    onBlur={() => setPreview(null)}
                    onClick={() => {
                      setPreview(null);
                      trackAction(date === selected ? "chart_clear" : "chart_day");
                      select(date === selected ? null : date);
                    }}>
                    <span className="sr-only">{shortDate(date)}, {label}</span>
                    {day && count == null ? (
                      <span className="chart-submitted"><Icon name={waiting ? "clock" : "check"} size={14} /></span>
                    ) : (
                      <span className="bar" aria-hidden="true" style={{ height: `${100 * (count ?? 0) / max}%` }}>
                        <span>{count}</span>
                      </span>
                    )}
                    <time aria-hidden="true" dateTime={date}>{Number(date.slice(-2))}</time>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : <p className="no-reports">No reports in the past 14 days.</p>}
      <div className="chart-caption">
        <Icon name={!active ? "calendar" : !peak ? active.date === data.today ? "check" : "clock" : metrics[metric].icon} size={23} />
        <div role="status" aria-atomic="true">
          <strong>
            {active ? fmtDate(active.date, { weekday: "short", month: "short", day: "numeric" })
              : `${shortDate(dates[0] ?? windowDates[0])} – ${shortDate(data.today)}`}
            {" · "}{plural(active?.reports ?? reports, "report")}
          </strong>
          {peak && activeCount != null ? (
            <span>{peakLabel(activeCount, metric)} · {fmtRange(peak.start, peak.end)}</span>
          ) : active ? <span>{active.date === data.today ? "Counts appear after midnight." : "Awaiting organizer review."}</span>
            : reports ? <span>Select a day to see its reports.</span> : null}
        </div>
        {selected && <button type="button" onClick={() => {
          trackAction("chart_clear");
          document.getElementById(`peak-${selected}`)?.focus({ preventScroll: true });
          setPreview(null);
          select(null);
        }}>All days <Icon name="close" size={16} /></button>}
      </div>
      {byDate.has(data.today) && (
        <p className="count-note">
          <Icon name="clock" size={17} />
          Today’s counts stay hidden until midnight, so nobody is influenced by other people’s counts.
        </p>
      )}
      <details className="chart-guide">
        <summary>How to interpret these counts <Icon name="down" size={16} /></summary>
        <p>Volunteers count each person and dog they see over their whole visit, including anyone who passes through.
          A report of 20 people could mean ten left before the next ten arrived.</p>
        <p>Each bar shows the highest count in one report for the group you chose. Longer visits can include more people.
          People with dogs are included in the people count.</p>
        <p>Visits can overlap, so adding reports can count someone twice. A blank day means no reports.
          A zero means someone looked and counted none. Flagged reports still count. Counts over {LIMITS.largeCount}{" "}
          are left out until an organizer approves them.</p>
      </details>
    </section>
  );
}

function DayCard({ day, today, metric, selected, collapsed, toggle, openReview }: {
  day: Day; today: string; metric: Metric; selected: boolean; collapsed: boolean; toggle: () => void;
  openReview: (report: ReviewTarget) => void;
}) {
  const [tip, setTip] = useState<{ index: number; clicked: boolean } | null>(null);
  useEffect(() => {
    if (tip === null) return;
    // A mouse hover can open the tip while keyboard focus is elsewhere.
    const dismiss = (e: KeyboardEvent) => { if (e.key === "Escape") setTip(null); };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [tip]);

  const photoCount = day.entries.reduce((total, entry) => total + (entry.photos?.length ?? 0), 0);
  const locationCount = day.entries.filter(entry => entry.hasLocation).length;
  const peak = day[metric];
  const scale = day.entries.every(entry => minutes(entry.start) >= daylight.from && minutes(entry.end) <= daylight.to)
    ? daylight : wholeDay;
  const percent = (span: number) => `${100 * span / (scale.to - scale.from)}%`;
  const title = day.date === today ? "Today" : day.date === addDays(today, -1) ? "Yesterday"
    : fmtDate(day.date, { weekday: "long" });

  return (
    <section className={`card day-card${selected ? " selected" : ""}`}>
      <h2>
        <button className="day-head" aria-expanded={!collapsed}
          aria-controls={`reports-${day.date}`} onClick={toggle}>
          <span>
            <span className="day-long">{title}</span>
            <span className="day-short">{day.date === today ? "Today" : fmtDate(day.date, { weekday: "short" })}</span>,{" "}
            <time dateTime={day.date}>{shortDate(day.date)}</time>
            {peak != null && (day.reports > 1 || collapsed) && <small>Highest report · {peakLabel(peak, metric)}</small>}
          </span>
          <span className="report-badge">
            {plural(day.reports, "report")}
            {photoCount > 0 && (
              <span className="attachment-count" role="img" aria-label={plural(photoCount, "shared photo")}>
                <Icon name="camera" size={15} /> {photoCount}
              </span>
            )}
            {locationCount > 0 && (
              <span className="attachment-count" role="img" aria-label={`${plural(locationCount, "report")} with location`}
                title="Reports with location">
                <Icon name="pin" size={15} /> {locationCount}
              </span>
            )}
          </span>
          <Icon name="down" size={17} />
        </button>
      </h2>
      <div id={`reports-${day.date}`} hidden={collapsed}>
        <div className="timeline-head" aria-hidden="true">
          <span>Visit time</span>
          <div className="time-scale">
            {scale.labels.map((label, i) => <span key={i}>{label}</span>)}
          </div>
          <span>Duration</span>
        </div>
        <ul className="entries" role="list" aria-label={`Reports for ${shortDate(day.date)}`}>
          {day.entries.map((entry, i) => {
            const start = minutes(entry.start);
            const span = minutes(entry.end) - start;
            const tipId = `count-tip-${day.date}-${i}`;
            const timeRange = fmtRange(entry.start, entry.end);
            return (
              <li key={entry.reportId}>
                <div className="report-time">
                  <span className="time-range">
                    {timeRange}
                    {entry.qualityFlagged && <ReportHint className="quality-flag" label="Flagged report" tipId={`flag-tip-${entry.reportId}`}
                      tip="An organizer thinks this report may be inaccurate."><Icon name="flagFilled" size={16} /></ReportHint>}
                    {entry.hasLocation && (
                      <span role="img" aria-label="Location attached" title="Location shared with organizers">
                        <Icon name="pin" size={16} />
                      </span>
                    )}
                  </span>
                  <span className="duration"><span className="sr-only">Duration </span>{durationLabel(visitDuration(day.date, entry.start, entry.end))}</span>
                  <div className="track" aria-hidden="true">
                    <div style={{ left: percent(start - scale.from), width: percent(span) }} />
                  </div>
                </div>
                <div className="row-summary">
                  {entry.people == null ? (
                    <div className="submission-help"
                      onPointerEnter={e => { if (e.pointerType === "mouse") setTip({ index: i, clicked: false }); }}
                      onPointerLeave={e => { if (e.pointerType === "mouse") setTip(null); }}>
                      <button type="button" className="submitted" aria-describedby={tipId}
                        onFocus={() => setTip({ index: i, clicked: false })} onBlur={() => setTip(null)}
                        onClick={e => {
                          e.currentTarget.focus({ preventScroll: true });
                          // Hover and focus can show the tip before the first click.
                          setTip(current => current?.index === i && current.clicked ? null : { index: i, clicked: true });
                        }}>
                        <Icon name="check" size={16} /> Submitted
                      </button>
                      <span role="tooltip" id={tipId} hidden={tip?.index !== i}>
                        Counts are hidden until midnight Pacific time.
                      </span>
                    </div>
                  ) : (
                    <div className="counts">
                      <span><b>{entry.people}</b> {entry.people === 1 ? "person" : "people"}</span>
                      <span><b>{entry.peopleWithDogs}</b> with dogs</span>
                      <span><b>{entry.dogs}</b> {entry.dogs === 1 ? "dog" : "dogs"}</span>
                      {entry.awaitingReview && <span>Awaiting review</span>}
                    </div>
                  )}
                  <ReportHint className="report-review" tipId={`review-tip-${entry.reportId}`}
                    tip="Ask the organizers to check this report." review={() => openReview({
                      id: entry.reportId, label: `${shortDate(day.date)} · ${timeRange}`,
                    })}>Flag</ReportHint>
                </div>
                <VisitConditions entry={entry} visit={{ date: day.date, start: entry.start, end: entry.end }}
                  tipId={`mars-tip-${entry.reportId}`} />
                {!!entry.photos?.length && <PhotoGrid photos={entry.photos}
                  context={`${shortDate(day.date)}, ${timeRange}`}
                  onOpen={() => trackAction("shared_photo_open")} />}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
