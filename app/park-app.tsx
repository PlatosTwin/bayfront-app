"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { changeCount, countRange, startCountHold, type CountName, type Counts } from "@/lib/counter";
import { locate, type LocationResult } from "@/lib/locate";
import Link from "next/link";
import { addDays, LIMITS, PARK, TEST_VISIT_MARKER } from "@/lib/park";
import { Icon, type IconName } from "./icons";
import ParkHeader from "./park-header";
import { PhotoGrid, PhotoPicker, type VisitPhotos } from "./visit-photos";
import Feedback from "./feedback";

type Entry = { start: string; end: string; people: number; peopleWithDogs: number; dogs: number; photos: string[] };
type Day = { date: string; reports: number; peakPeople: number; peakDogs: number; entries: Entry[] };
type DaysResponse = { today: string; from: string; days: Day[] };

type LocState = { kind: "off" | "asking" } | LocationResult;
const locationHelp = {
  blocked: "Location access is blocked. Allow location for this site in your browser, then try again.",
  timeout: "Your phone didn’t find a location in time. Try again with a better signal.",
  unavailable: "Your device couldn’t find a location. Check that Location Services is on.",
  unsupported: "This browser can’t share a location. Open the secure link in Safari or another browser.",
};

function fmtTime(hhmm: string) {
  const [h, m] = hhmm.split(":");
  return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? "AM" : "PM"}`;
}

function fmtRange(a: string, b: string) {
  return `${fmtTime(a)} – ${fmtTime(b)}`;
}

function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", opts);
}

function minutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

function currentView() {
  return location.hash === "#past" ? "past" : "log";
}

export default function ParkApp() {
  const view = useSyncExternalStore(subscribeHash, currentView, () => null);
  const [visit, setVisit] = useState(0);
  const [draft, setDraft] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, visit]);

  return (
    <>
      <ParkHeader />
      <div className="shell">
        <nav className="tabs" aria-label="Park counts">
          <a href="#log" aria-current={view !== "past" ? "page" : undefined}>
            <Icon name="log" /> Log a visit
          </a>
          <a href="#past" aria-current={view === "past" ? "page" : undefined}>
            <Icon name="chart" /> Past Days
          </a>
        </nav>
        <main>
          {view === null ? <Loading /> : (
            <>
              {/* Keep the unfinished report in memory while the visitor checks past counts. */}
              {(view === "log" || draft) && (
                <div hidden={view === "past"}>
                  <LogForm key={visit} onNewVisit={() => setVisit(visit + 1)} draft={draft} setDraft={setDraft} />
                </div>
              )}
              {/* Refresh history if a pending save finishes while it is open. */}
              {view === "past" && <PastDays key={draft ? "draft" : "saved"} />}
            </>
          )}
        </main>
        <footer className="foot">
          <p><Icon name="lock" size={15} /> Notes, contact details and location stay private.</p>
          <div className="foot-links">
            <a href="https://www.savebayfrontdogpark.org/" target="_blank" rel="noopener noreferrer"
              aria-label="Save Bayfront Dog Park (opens in a new tab)">
              Save Bayfront Dog Park <Icon name="external" size={15} />
            </a>
            <Feedback />
            <Link href="/admin" prefetch={false} className="admin-link">Admin</Link>
          </div>
        </footer>
      </div>
    </>
  );
}

// Use park time, even if the visitor's phone is set to a different time zone.
function defaults() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: PARK.timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date());
  const clock = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const today = `${clock.year}-${clock.month}-${clock.day}`;
  const end = Math.floor(minutes(`${clock.hour}:${clock.minute}`) / 15) * 15;
  const time = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

  // The API only accepts intervals within one calendar day.
  return {
    today,
    date: end === 0 ? addDays(today, -1) : today,
    start: end === 0 ? "23:30" : time(Math.max(0, end - 30)),
    end: end === 0 ? "23:59" : time(end),
  };
}

type FormError = { field?: string; message: string };

function LogForm({ onNewVisit, draft, setDraft }: {
  onNewVisit: () => void; draft: boolean; setDraft: (draft: boolean) => void;
}) {
  const [init] = useState(defaults);
  const [today, setToday] = useState(init.today);
  const [date, setDate] = useState(init.date);
  const [start, setStart] = useState(init.start);
  const [end, setEnd] = useState(init.end);
  const [counts, setCounts] = useState<Counts>({ people: 0, peopleWithDogs: 0, dogs: 0 });
  const { people, peopleWithDogs: withDogs, dogs } = counts;
  const [countHint, setCountHint] = useState("");
  const [notes, setNotes] = useState("");
  const testVisit = notes.includes(TEST_VISIT_MARKER);
  const [photos, setPhotos] = useState<VisitPhotos>({ files: [], shared: false, busy: false });
  const [loc, setLoc] = useState<LocState>({ kind: "off" });
  const locationRequest = useRef<AbortController | null>(null);
  const locationNotice = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<FormError | null>(null);
  const sending = status === "sending";
  const expired = date < addDays(today, -LIMITS.daysBack);

  // A phone may reopen this tab the next day. Keep any edited visit intact.
  useEffect(() => {
    if (status !== "idle") return;
    function refresh() {
      if (document.hidden) return;
      const current = defaults();
      setToday(current.today);
      if (!draft) {
        setDate(current.date);
        setStart(current.start);
        setEnd(current.end);
      }
    }
    window.addEventListener("hashchange", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("hashchange", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [draft, status]);

  useEffect(() => () => locationRequest.current?.abort(), []);

  useEffect(() => {
    if (loc.kind === "error" && currentView() === "log")
      locationNotice.current?.scrollIntoView({ block: "nearest" });
  }, [loc]);

  const toggleLocation = () => {
    setDraft(true);
    locationRequest.current?.abort();
    if (loc.kind === "on" || loc.kind === "asking") {
      setLoc({ kind: "off" });
    } else {
      const request = new AbortController();
      locationRequest.current = request;
      setLoc({ kind: "asking" });
      locate(navigator.geolocation, request.signal, setLoc);
    }
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (sending || photos.busy) return;
    const form = e.currentTarget;
    const details = new FormData(form);
    const email = String(details.get("email") ?? "").trim();

    function invalid(field: string, message: string) {
      setError({ field, message });
      const input = form.elements.namedItem(field) as HTMLElement;
      const section = input.closest("details");
      if (section) section.open = true;
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "center" });
    }

    if (expired) return invalid("date", "Choose a visit date in the past week.");
    if (!start || !end) return invalid(!start ? "start" : "end", "Enter both visit times.");
    if (end <= start) return invalid("end", "Choose an end time after the start time.");
    if (!people) return invalid("people", "Include at least one person in the total. Count yourself, too.");
    if (withDogs > people) return invalid("peopleWithDogs", "People with dogs can’t exceed the total number of people.");
    if (dogs && !withDogs) return invalid("dogs", "Count at least one person with a dog first.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return invalid("email", "Check your email address or leave it blank.");
    }

    setStatus("sending");
    setError(null);
    locationRequest.current?.abort();
    if (loc.kind === "asking") setLoc({ kind: "off" });
    try {
      const entry = JSON.stringify({
        date, start, end, people, peopleWithDogs: withDogs, dogs,
        name: details.get("name"), email, phone: details.get("phone"),
        location: loc.kind === "on" ? loc.loc : null,
        sharePhotos: photos.shared && !testVisit, notes,
      });
      const payload = new FormData();
      payload.set("entry", entry);
      photos.files.forEach(file => payload.append("photo", file, "photo.jpg"));
      const res = await fetch("/api/entries", {
        method: "POST",
        ...(photos.files.length
          ? { body: payload }
          : { body: entry, headers: { "content-type": "application/json" } }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError({ message: j.error ?? "We couldn’t save your count. Please try again." });
        setStatus("idle");
        return;
      }
      setStatus("done");
      setDraft(false);
      if (currentView() === "log") window.scrollTo(0, 0);
    } catch {
      setError({ message: "We couldn’t save your count. Check your connection and try again." });
      setStatus("idle");
    }
  };

  if (status === "done") {
    return (
      <section className="card message" role="status">
        <div className="badge"><Icon name="check" size={30} /></div>
        <h2>{testVisit ? "Test visit saved" : "Count saved"}</h2>
        <p>{fmtDate(date, { month: "long", day: "numeric" })} · {fmtRange(start, end)}</p>
        <p className="receipt">{plural(people, "person", "people")} · {withDogs} with dogs · {plural(dogs, "dog")}</p>
        {testVisit && <p>Only organizers can see this visit. It won’t appear in Past Days.</p>}
        {photos.files.length > 0 && (
          <p>{plural(photos.files.length, "photo")} {photos.shared && !testVisit ? "shared in Past Days" : "saved for organizers only"}</p>
        )}
        <button className="btn primary" onClick={onNewVisit}>Log another visit</button>
        <a className="btn" href="#past">See past days</a>
      </section>
    );
  }

  const fieldError = (field: string) => error?.field === field;
  const edit = () => {
    setDraft(true);
    setError(null);
  };
  const updateCount = (name: CountName, value: React.SetStateAction<number>, hint = "") => {
    edit();
    setCountHint(hint);
    setCounts(current => changeCount(current, name, value, LIMITS.maxCount));
  };
  const problem = <p className="error" role="alert" id="error">{error?.message}</p>;

  return (
    <form onSubmit={submit} onChange={edit} noValidate>
      <fieldset disabled={sending} className="stack">
        <section className="card when" aria-label="Visit date and time">
          <label className="field date">
            Date
            <span className="picker">
              <Icon name="calendar" size={18} />
              <select name="date" value={date} onChange={e => setDate(e.target.value)}
                aria-invalid={fieldError("date")} aria-describedby={fieldError("date") ? "error" : undefined}>
                {expired && <option value={date} disabled>{shortDate(date)}</option>}
                {Array.from({ length: LIMITS.daysBack + 1 }, (_, i) => {
                  const day = addDays(today, -i);
                  const label = fmtDate(day, { month: "short", day: "numeric", weekday: i ? "short" : undefined });
                  return <option key={day} value={day}>{i ? label : `Today, ${label}`}</option>;
                })}
              </select>
              <Icon name="down" size={16} />
            </span>
          </label>
          <TimeField name="start" label="From" value={start} onChange={setStart} invalid={fieldError("start")} />
          <TimeField name="end" label="To" value={end} onChange={setEnd} invalid={fieldError("end")} />
          {(fieldError("date") || fieldError("start") || fieldError("end")) && problem}
        </section>

        <section className="card tally">
          <h2>Who did you see?</h2>
          <p className="hint">Include yourself. Estimates are fine.</p>
          {counterFields.map(field => (
            <Counter key={field.name} {...field} counts={counts} onChange={updateCount}
              invalid={fieldError(field.name)} onHint={setCountHint} />
          ))}
          <p id="count-help" className="count-help" role="status">
            <Icon name={countHint ? "message" : "keyboard"} size={18} />
            {countHint || "Tap a number to type, or hold + or −."}
          </p>
          {counterFields.some(field => fieldError(field.name)) && problem}
        </section>

        <section className="card extras" aria-label="Optional details">
          <PhotoPicker value={photos} testVisit={testVisit} onChange={next => { edit(); setPhotos(next); }} />
          <details className="optional">
            <summary>
              <Icon name="note" size={21} />
              Visit notes
              <span>{testVisit ? "Test visit" : notes.trim() ? "Added" : "Optional"}</span>
              <Icon name="down" size={18} />
            </summary>
            <div className="contact">
              <label className="field">
                What did you notice?
                <textarea name="notes" rows={3} value={notes} onChange={e => {
                  const text = e.target.value;
                  setNotes(text);
                  if (photos.shared && text.includes(TEST_VISIT_MARKER))
                    setPhotos(current => ({ ...current, shared: false }));
                }}
                  placeholder="Weather, unusual activity, or anything else…" maxLength={LIMITS.notes}
                  aria-describedby="notes-hint" />
              </label>
              <p id="notes-hint" className="hint" role="status">
                {testVisit ? "Only organizers can see this test visit. It won’t appear in Past Days."
                  : "Only organizers can read your notes."}
              </p>
            </div>
          </details>
          <details className="optional">
            <summary>
              <Icon name="user" size={21} />
              Contact &amp; location
              <span>{loc.kind === "on" ? "Location on" : "Optional"}</span>
              <Icon name="down" size={18} />
            </summary>
            <div className="contact">
              <p className="hint">Only the organizers can see these details. You can skip any of them.</p>
              <label className="field">Name<input name="name" autoComplete="name" maxLength={120} /></label>
              <label className="field">
                Email
                <input name="email" type="email" autoComplete="email" maxLength={200}
                  aria-invalid={fieldError("email")} aria-describedby={fieldError("email") ? "error" : undefined} />
              </label>
              {fieldError("email") && problem}
              <label className="field">Phone<input name="phone" type="tel" autoComplete="tel" maxLength={40} /></label>
              <div className="switch-row">
                <span><Icon name="pin" /> Share current location</span>
                <button type="button" role="switch" aria-checked={loc.kind === "on" || loc.kind === "asking"}
                  aria-label="Share current location" aria-describedby="location-status" onClick={toggleLocation} />
              </div>
              <div ref={locationNotice} className={loc.kind === "error" ? "location-notice" : "location-status"}>
                <p role="status" id="location-status" className="hint">
                  {loc.kind === "asking" ? "Finding your location… Allow access if prompted." :
                    loc.kind === "on" ? "Location attached. Only organizers can see it." :
                    loc.kind === "error" ? locationHelp[loc.reason] :
                    "This helps organizers check that counts come from the park."}
                </p>
                {loc.kind === "error" && <>
                  {loc.reason === "blocked" && <p className="hint">
                    On iPhone, check Settings → Privacy &amp; Security → Location Services.
                    Allow your browser access while using the app. If you opened a link in another app, try Safari.
                  </p>}
                  <div><button type="button" onClick={toggleLocation}>Try again</button>
                    <span>You can save without location.</span></div>
                </>}
              </div>
            </div>
          </details>
        </section>
        {error && !error.field && problem}
        <button className="btn primary save" type="submit" disabled={photos.busy}>
          {!sending && !photos.busy && loc.kind !== "asking" && <Icon name="check" size={22} />}
          {photos.busy ? "Preparing photos…" : sending ? "Saving…" : loc.kind === "asking" ? "Save without location"
            : testVisit ? "Save test visit" : "Save count"}
        </button>
      </fieldset>
    </form>
  );
}

function TimeField({ name, label, value, onChange, invalid }: {
  name: string; label: string; value: string; onChange: (time: string) => void; invalid: boolean;
}) {
  return (
    <label className="field time-field">
      {label}
      <span className="picker">
        <Icon name="clock" size={18} />
        <input type="time" name={name} value={value} onChange={e => onChange(e.target.value)}
          aria-invalid={invalid} aria-describedby={invalid ? "error" : undefined} required />
      </span>
    </label>
  );
}

function CountButton({ label, direction, disabled, step }: {
  label: string; direction: 1 | -1; disabled: boolean; step: () => void;
}) {
  const press = useRef<{ pointer: number; stop: () => boolean } | null>(null);
  const skipClick = useRef(false);

  function end(cancel = false) {
    if (!press.current) return;
    skipClick.current = press.current.stop() || cancel;
    press.current = null;
  }

  useEffect(() => {
    const cancel = () => end(true);
    if (disabled) return cancel();
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    window.addEventListener("hashchange", cancel);
    return () => {
      cancel();
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
      window.removeEventListener("hashchange", cancel);
    };
  }, [disabled]);

  function outside(e: React.PointerEvent<HTMLButtonElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
  }

  return (
    <button type="button" disabled={disabled}
      aria-label={`${direction === 1 ? "One more" : "One fewer"}: ${label}`}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        end(true);
        skipClick.current = false;
        const button = e.currentTarget;
        button.setPointerCapture(e.pointerId);
        const stop = startCountHold(() => {
          if (button.matches(":disabled") || !button.getClientRects().length) end(true);
          else step();
        });
        press.current = { pointer: e.pointerId, stop };
      }}
      onPointerMove={e => { if (press.current?.pointer === e.pointerId && outside(e)) end(true); }}
      onPointerUp={e => { if (press.current?.pointer === e.pointerId) end(outside(e)); }}
      onPointerCancel={() => end(true)}
      onLostPointerCapture={() => end(true)}
      onContextMenu={e => e.preventDefault()}
      onClick={e => {
        if (!skipClick.current || e.detail === 0) step();
        skipClick.current = false;
      }}>
      <Icon name={direction === 1 ? "plus" : "minus"} size={22} />
    </button>
  );
}

const counterFields = [
  { name: "people", icon: "people", label: "Total people" },
  { name: "peopleWithDogs", icon: "walker", label: "People with dogs" },
  { name: "dogs", icon: "paw", label: "Dogs" },
] as const;

function Counter({ name, icon, label, counts, onChange, invalid, onHint }: {
  name: CountName; icon: IconName; label: string; counts: Counts;
  onChange: (name: CountName, next: React.SetStateAction<number>, hint?: string) => void;
  invalid: boolean; onHint: (text: string) => void;
}) {
  const value = counts[name];
  const { min, max } = countRange(name, counts, LIMITS.maxCount);
  const lowerHint = name === "people" ? `Total people must be at least ${min}.` : "Set Dogs to 0 first.";
  const upperHint = max === LIMITS.maxCount ? `The maximum is ${max}.`
    : name === "dogs" ? "Count people with dogs first." : "Increase Total people first.";
  // A partial number can be below the minimum while replacing, for example, 15 with 20.
  const [partial, setPartial] = useState<string | null>(null);
  function step(by: number) {
    setPartial(null);
    onChange(name, current => current + by);
  }
  return (
    <div className="counter" onPointerDownCapture={e => {
      const target = e.target as HTMLElement;
      if (!max || target.matches("button:disabled:last-child")) onHint(upperHint);
      else if (min && target.matches("button:disabled:first-child")) onHint(lowerHint);
    }}>
      <label htmlFor={name}><Icon name={icon} size={26} /> {label}</label>
      <div className="stepper">
        <CountButton label={label} direction={-1} step={() => step(-1)} disabled={value <= min} />
        <input
          name={name} id={name} inputMode="numeric" pattern="[0-9]*" autoComplete="off"
          value={partial ?? value} placeholder={String(min)} disabled={!max} title={!max ? upperHint : undefined}
          onFocus={e => {
            if (!value) setPartial("");
            const field = e.currentTarget;
            requestAnimationFrame(() => { if (field === document.activeElement) field.select(); });
          }}
          onBlur={() => setPartial(null)}
          onKeyDown={e => {
            if (e.key === "Enter" && min > 0 && partial !== null) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
          onChange={e => {
            const digits = e.target.value.replace(/\D/g, "");
            const next = Number(digits);
            setPartial(!digits ? "" : next > 0 && next < min ? String(next) : null);
            onChange(name, next, next < min ? lowerHint : next > max ? upperHint : "");
          }}
          aria-invalid={invalid} aria-describedby={invalid ? "error" : "count-help"}
        />
        <CountButton label={label} direction={1} step={() => step(1)} disabled={value >= max} />
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading">
      <div className="card skeleton" style={{ height: 108 }} />
      <div className="card skeleton" style={{ height: 270 }} />
    </div>
  );
}

// ---------- past days ----------

const DAY_MINUTES = 24 * 60;
type Metric = "peakPeople" | "peakDogs";

function peakLabel(day: Day, metric: Metric) {
  return metric === "peakPeople" ? plural(day.peakPeople, "person", "people") : plural(day.peakDogs, "dog");
}

function durationLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} hr${rest ? ` ${rest} min` : ""}`;
}

function PastDays() {
  const [data, setData] = useState<DaysResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [metric, setMetric] = useState<Metric>("peakPeople");
  const [selected, setSelected] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    fetch("/api/days?days=30", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((j: DaysResponse) => live && setData(j))
      .catch(() => live && setError("Couldn't load past days."));
    return () => {
      live = false;
    };
  }, [attempt]);

  const retry = () => {
    setError(null);
    setData(null);
    setAttempt((n) => n + 1);
  };

  if (error) {
    return (
      <section className="card message">
        <h2 role="alert">{error}</h2>
        <button className="btn primary" onClick={retry}>Try again</button>
      </section>
    );
  }

  if (!data) return <Loading />;

  if (!data.days.length) {
    return (
      <section className="card message">
        <div className="badge"><Icon name="chart" size={28} /></div>
        <h2>No recent counts</h2>
        <p>No one has logged a visit in the last 30 days.</p>
        <a className="btn primary" href="#log">Log a visit</a>
      </section>
    );
  }

  return (
    <div className="stack history">
      <Chart data={data} metric={metric} setMetric={setMetric} selected={selected} select={setSelected} />
      {data.days.filter(day => !selected || day.date === selected).map((d) => (
        <DayCard key={selected ? "selected-" + d.date : d.date} day={d} today={data.today} metric={metric} selected={!!selected} />
      ))}
    </div>
  );
}

function shortDate(iso: string) {
  return fmtDate(iso, { month: "short", day: "numeric" });
}

function Chart({ data, metric, setMetric, selected, select }: {
  data: DaysResponse; metric: Metric; setMetric: (metric: Metric) => void;
  selected: string | null; select: (date: string | null) => void;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const byDate = new Map(data.days.map(d => [d.date, d]));
  const dates = Array.from({ length: 14 }, (_, i) => addDays(data.today, i - 13));
  const max = Math.max(1, ...dates.map(d => byDate.get(d)?.[metric] ?? 0));
  const reports = dates.reduce((sum, d) => sum + (byDate.get(d)?.reports ?? 0), 0);
  const active = byDate.get(preview ?? selected ?? "");
  const peak = active?.entries.find(entry =>
    (metric === "peakPeople" ? entry.people : entry.dogs) === active[metric]
  );

  return (
    <section className="card chart-card">
      <div className="chart-head">
        <h2>Daily peaks</h2>
        <div className="metrics" role="group" aria-label="Show daily peaks for">
          <button aria-pressed={metric === "peakPeople"} onClick={() => setMetric("peakPeople")}>People</button>
          <button aria-pressed={metric === "peakDogs"} onClick={() => setMetric("peakDogs")}>Dogs</button>
        </div>
      </div>
      <p className="hint">Highest count in a single visit each day</p>
      {reports ? (
        <ul className="chart" aria-label={metric === "peakPeople" ? "Most people" : "Most dogs"}
          onPointerLeave={() => setPreview(null)}
          onKeyDown={e => {
            if (e.key === "Escape") {
              setPreview(null);
              select(null);
            }
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
            const i = buttons.indexOf(e.target as HTMLButtonElement);
            buttons[i + (e.key === "ArrowRight" ? 1 : -1)]?.focus();
          }}>
          {dates.map(date => {
            const day = byDate.get(date);
            const count = day?.[metric];
            const label = day ? `${peakLabel(day, metric)}, ${plural(day.reports, "report")}` : "No reports";
            return (
              <li key={date} onPointerEnter={e => {
                if (e.pointerType === "mouse") setPreview(day ? date : null);
              }}>
                <button type="button" disabled={!day} aria-pressed={date === selected}
                  aria-label={`${shortDate(date)}, ${label}`}
                  className={active?.date === date ? "highlight" : undefined}
                  onFocus={e => { if (e.currentTarget.matches(":focus-visible")) setPreview(date); }}
                  onBlur={() => setPreview(null)}
                  onClick={() => {
                    setPreview(null);
                    select(date === selected ? null : date);
                  }}>
                  <span className="bar" style={{ height: `${100 * (count ?? 0) / max}%` }}>
                    <span>{count}</span>
                  </span>
                  <time dateTime={date}>{Number(date.slice(-2))}</time>
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p className="no-reports">No visits in the past 14 days.</p>}
      <div className="chart-caption">
        <Icon name={active ? (metric === "peakPeople" ? "people" : "paw") : "calendar"} size={23} />
        <div role="status" aria-atomic="true">
          <strong>
            {active ? fmtDate(active.date, { weekday: "short", month: "short", day: "numeric" })
              : `${shortDate(dates[0])} – ${shortDate(data.today)}`}
            {" · "}{plural(active?.reports ?? reports, "report")}
          </strong>
          {active && peak ? (
            <span>{peakLabel(active, metric)} · {fmtRange(peak.start, peak.end)}</span>
          ) : reports ? <span>Select a day to see its reports.</span> : null}
        </div>
        {selected && <button type="button" onClick={() => select(null)}>All days <Icon name="close" size={16} /></button>}
      </div>
    </section>
  );
}

function DayCard({ day, today, metric, selected }: {
  day: Day; today: string; metric: Metric; selected: boolean;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const photoCount = day.entries.reduce((total, entry) => total + (entry.photos?.length ?? 0), 0);
  const title = day.date === today ? "Today" : day.date === addDays(today, -1) ? "Yesterday"
    : fmtDate(day.date, { weekday: "long" });

  return (
    <section className={`card day-card${selected ? " selected" : ""}`}>
      <h2>
        <button className="day-head" aria-expanded={!collapsed}
          aria-controls={`reports-${day.date}`} onClick={() => setCollapsed(!collapsed)}>
          <span>
            <span className="day-long">{title}</span>
            <span className="day-short">{fmtDate(day.date, { weekday: "short" })}</span>,{" "}
            <time dateTime={day.date}>{shortDate(day.date)}</time>
            {(day.reports > 1 || collapsed) && <small>Peak of {peakLabel(day, metric)}</small>}
          </span>
          <span className="report-badge">
            {plural(day.reports, "report")}
            {photoCount > 0 && (
              <span className="photo-count" role="img" aria-label={plural(photoCount, "shared photo")}>
                <Icon name="camera" size={15} /> {photoCount}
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
            <span>12 AM</span>
            <span>6 AM</span>
            <span>Noon</span>
            <span>6 PM</span>
            <span>12 AM</span>
          </div>
          <span>Duration</span>
        </div>
        <ul className="entries">
          {day.entries.map((entry, i) => {
            const start = minutes(entry.start);
            const duration = minutes(entry.end) - start;
            return (
              <li key={i}>
                <div className="report-time">
                  <span>{fmtRange(entry.start, entry.end)}</span>
                  <span className="duration">{durationLabel(duration)}</span>
                  <div className="track" aria-hidden="true">
                    <div style={{ left: `${100 * start / DAY_MINUTES}%`, width: `${100 * duration / DAY_MINUTES}%` }} />
                  </div>
                </div>
                <div className="counts">
                  <span><b>{entry.people}</b> {entry.people === 1 ? "person" : "people"}</span>
                  <span><b>{entry.peopleWithDogs}</b> with dogs</span>
                  <span><b>{entry.dogs}</b> {entry.dogs === 1 ? "dog" : "dogs"}</span>
                </div>
                {!!entry.photos?.length && <PhotoGrid photos={entry.photos} />}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
