"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

type Tab = "log" | "past";

type Entry = { start: string; end: string; people: number; peopleWithDogs: number; dogs: number };
type Day = { date: string; reports: number; peakPeople: number; peakDogs: number; entries: Entry[] };
type DaysResponse = { today: string; from: string; days: Day[] };

type Loc = { lat: number; lng: number; accuracy: number };
type LocState =
  | { kind: "off" }
  | { kind: "asking" }
  | { kind: "on"; loc: Loc }
  | { kind: "error"; message: string };

// ---------- small helpers ----------

const pad = (n: number) => String(n).padStart(2, "0");

function localDate(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function roundedTime(d: Date, minusMinutes = 0) {
  const t = new Date(d.getTime() - minusMinutes * 60000);
  const m = Math.floor(t.getMinutes() / 15) * 15;
  return `${pad(t.getHours())}:${pad(m)}`;
}

function fmtTime(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h < 12 ? "am" : "pm";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12}${suffix}` : `${h12}:${pad(m)}${suffix}`;
}

function fmtRange(a: string, b: string) {
  return `${fmtTime(a)} – ${fmtTime(b)}`;
}

function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", opts);
}

function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
}

function minutes(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- app ----------

function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}
const noop = () => () => {};

export default function ParkApp() {
  const tab = useSyncExternalStore<Tab>(
    subscribeHash,
    () => (location.hash === "#past" ? "past" : "log"),
    () => "log",
  );
  // True only in the browser, so the form can read the visitor's clock.
  const mounted = useSyncExternalStore(noop, () => true, () => false);

  const go = (t: Tab) => {
    location.hash = t;
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="shell">
      <header className="top">
        <div className="brand">
          <span className="mark" aria-hidden>
            <svg viewBox="0 0 24 24" width="18" height="18">
              <path d="M3 17c2.5-2 4.5-2 7 0s4.5 2 7 0 3.5-1.6 4-2" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M8 11.5 12 5l4 6.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <div>
            <h1>Bayfront Park Count</h1>
            <p className="sub">Who uses the park, counted by neighbors</p>
          </div>
        </div>
        <nav className="tabs" role="tablist" aria-label="Sections">
          <button role="tab" aria-selected={tab === "log"} className={tab === "log" ? "on" : ""} onClick={() => go("log")}>
            Log a visit
          </button>
          <button role="tab" aria-selected={tab === "past"} className={tab === "past" ? "on" : ""} onClick={() => go("past")}>
            Past days
          </button>
        </nav>
      </header>

      <main>{tab === "past" ? <PastDays /> : mounted ? <LogForm onSeePast={() => go("past")} /> : null}</main>

      <footer className="foot">
        <p>Bayfront Park, Mill Valley · Off-leash and bike-free</p>
      </footer>
    </div>
  );
}

// ---------- log form ----------

function defaults() {
  const now = new Date();
  const today = localDate(now);
  return { today, minDate: addDays(today, -7), start: roundedTime(now, 30), end: roundedTime(now) };
}

function LogForm({ onSeePast }: { onSeePast: () => void }) {
  const [init] = useState(defaults);
  const [date, setDate] = useState(init.today);
  const [start, setStart] = useState(init.start);
  const [end, setEnd] = useState(init.end);
  const [people, setPeople] = useState(0);
  const [withDogs, setWithDogs] = useState(0);
  const [dogs, setDogs] = useState(0);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [loc, setLoc] = useState<LocState>({ kind: "off" });
  const [status, setStatus] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const { today, minDate } = init;

  const reset = () => {
    const d = defaults();
    setDate(d.today);
    setStart(d.start);
    setEnd(d.end);
    setPeople(0);
    setWithDogs(0);
    setDogs(0);
    setError(null);
  };

  const askLocation = () => {
    if (!("geolocation" in navigator)) {
      setLoc({ kind: "error", message: "This browser can't share location." });
      return;
    }
    setLoc({ kind: "asking" });
    navigator.geolocation.getCurrentPosition(
      (p) =>
        setLoc({
          kind: "on",
          loc: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy) },
        }),
      (e) =>
        setLoc({
          kind: "error",
          message: e.code === e.PERMISSION_DENIED ? "Location was not allowed. That's fine." : "Couldn't get a location. That's fine.",
        }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const problem = useMemo(() => {
    if (!start || !end) return "Enter a start and end time.";
    if (end <= start) return "The end time must be after the start time.";
    if (people < 1) return "Count at least one person.";
    if (withDogs > people) return "People with dogs can't be more than total people.";
    return null;
  }, [start, end, people, withDogs]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (problem) {
      setError(problem);
      return;
    }
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch("/api/entries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          date, start, end, people, peopleWithDogs: withDogs, dogs,
          name, email, phone,
          location: loc.kind === "on" ? loc.loc : null,
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? "Something went wrong. Try again.");
      }
      setStatus("done");
      window.scrollTo({ top: 0 });
    } catch (err) {
      setStatus("idle");
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    }
  };

  if (status === "done") {
    return (
      <section className="card done" aria-live="polite">
        <div className="check" aria-hidden>
          <svg viewBox="0 0 24 24" width="28" height="28">
            <path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        <h2>Thanks. Your count is in.</h2>
        <p className="muted">
          {plural(people, "person", "people")}, {plural(dogs, "dog")}, {fmtRange(start, end)}
        </p>
        <div className="row-buttons">
          <button className="btn primary" onClick={() => { reset(); setStatus("idle"); }}>
            Log another visit
          </button>
          <button className="btn ghost" onClick={onSeePast}>
            See past days
          </button>
        </div>
      </section>
    );
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <section className="card">
        <h2 className="label">When were you there?</h2>
        <div className="when">
          <label className="field date">
            <span>Date</span>
            <input type="date" value={date} min={minDate} max={today} onChange={(e) => setDate(e.target.value)} required />
          </label>
          <label className="field">
            <span>From</span>
            <input type="time" step={300} value={start} onChange={(e) => setStart(e.target.value)} required />
          </label>
          <label className="field">
            <span>To</span>
            <input type="time" step={300} value={end} onChange={(e) => setEnd(e.target.value)} required />
          </label>
        </div>
      </section>

      <section className="card">
        <h2 className="label">What did you see?</h2>
        <p className="hint">Rough counts are fine. Count yourself too.</p>
        <Counter label="People in total" value={people} onChange={setPeople} />
        <Counter label="People with dogs" value={withDogs} onChange={setWithDogs} max={people} />
        <Counter label="Dogs" value={dogs} onChange={setDogs} />
      </section>

      <details className="card optional">
        <summary>
          <span>
            <span className="label">Add your name or contact</span>
            <span className="tag">Optional</span>
          </span>
          <svg className="chev" viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <p className="hint">Only the organizers see this. It never appears in the public counts.</p>
        <div className="contact">
          <label className="field">
            <span>Name</span>
            <input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>Email</span>
            <input type="email" inputMode="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="field">
            <span>Phone</span>
            <input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
        </div>
      </details>

      <section className="card loc">
        <div>
          <h2 className="label">Share your location</h2>
          <p className="hint">
            Optional. It helps us check that reports come from the park. It is never shown publicly.
          </p>
        </div>
        {loc.kind === "on" ? (
          <div className="loc-on">
            <span className="dot" aria-hidden /> Location added
            <button type="button" className="link" onClick={() => setLoc({ kind: "off" })}>Remove</button>
          </div>
        ) : (
          <button type="button" className="btn ghost small" onClick={askLocation} disabled={loc.kind === "asking"}>
            {loc.kind === "asking" ? "Getting location…" : "Add location"}
          </button>
        )}
        {loc.kind === "error" && <p className="hint">{loc.message}</p>}
      </section>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="submit-bar">
        <button className="btn primary wide" type="submit" disabled={status === "sending"}>
          {status === "sending" ? "Saving…" : "Save count"}
        </button>
      </div>
    </form>
  );
}

function Counter({ label, value, onChange, max = 500 }: { label: string; value: number; onChange: (n: number) => void; max?: number }) {
  const set = (n: number) => onChange(Math.max(0, Math.min(500, Math.round(n))));
  const over = value > max;
  return (
    <div className={`counter${over ? " over" : ""}`}>
      <span className="counter-label">{label}</span>
      <div className="stepper">
        <button type="button" aria-label={`One fewer: ${label}`} onClick={() => set(value - 1)} disabled={value <= 0}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden><path d="M6 12h12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
        </button>
        <input
          aria-label={label}
          inputMode="numeric"
          pattern="[0-9]*"
          value={String(value)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => set(Number(e.target.value.replace(/\D/g, "") || 0))}
        />
        <button type="button" aria-label={`One more: ${label}`} onClick={() => set(value + 1)}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden><path d="M6 12h12M12 6v12" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
        </button>
      </div>
    </div>
  );
}

// ---------- past days ----------

const DAY_START = 5 * 60; // 5am
const DAY_END = 24 * 60; // midnight

function PastDays() {
  const [data, setData] = useState<DaysResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  if (error)
    return (
      <section className="card empty">
        <p>{error}</p>
        <button className="btn ghost small" onClick={retry}>Try again</button>
      </section>
    );

  if (!data)
    return (
      <div className="stack" aria-busy>
        <div className="card skeleton" style={{ height: 196 }} />
        <div className="card skeleton" style={{ height: 140 }} />
      </div>
    );

  const totalReports = data.days.reduce((s, d) => s + d.reports, 0);

  if (totalReports === 0)
    return (
      <section className="card empty">
        <h2>No counts yet</h2>
        <p className="muted">Be the first to log who you see at the park.</p>
        <a className="btn primary" href="#log">Log a visit</a>
      </section>
    );

  return (
    <div className="stack">
      <Chart data={data} />
      {data.days.map((d) => (
        <DayCard key={d.date} day={d} today={data.today} />
      ))}
    </div>
  );
}

function Chart({ data }: { data: DaysResponse }) {
  const n = 14;
  const byDate = new Map(data.days.map((d) => [d.date, d]));
  const dates = Array.from({ length: n }, (_, i) => addDays(data.today, i - (n - 1)));
  const max = Math.max(1, ...dates.map((d) => byDate.get(d)?.peakPeople ?? 0));
  const reports = dates.reduce((s, d) => s + (byDate.get(d)?.reports ?? 0), 0);

  return (
    <section className="card">
      <div className="chart-head">
        <h2 className="label">Most people at once, last 14 days</h2>
        <span className="muted small">{plural(reports, "report")}</span>
      </div>
      <div className="chart" role="img" aria-label="Bar chart of the highest number of people reported at one time, per day, for the last 14 days">
        {dates.map((d) => {
          const day = byDate.get(d);
          const v = day?.peakPeople ?? 0;
          const isToday = d === data.today;
          return (
            <div key={d} className="col" title={day ? `${fmtDate(d, { month: "short", day: "numeric" })}: ${v} people` : "No reports"}>
              <span className="val">{v || ""}</span>
              <div className="bar-wrap">
                <div className={`bar${v ? "" : " none"}`} style={{ height: v ? `${Math.max(6, (v / max) * 100)}%` : undefined }} />
              </div>
              <span className={`day${isToday ? " today" : ""}`}>{fmtDate(d, { weekday: "narrow" })}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function DayCard({ day, today }: { day: Day; today: string }) {
  const title =
    day.date === today
      ? "Today"
      : day.date === addDays(today, -1)
        ? "Yesterday"
        : fmtDate(day.date, { weekday: "long" });
  const span = DAY_END - DAY_START;

  return (
    <section className="card day-card">
      <div className="day-head">
        <div>
          <h2>{title}</h2>
          <p className="muted small">{fmtDate(day.date, { month: "long", day: "numeric" })} · {plural(day.reports, "report")}</p>
        </div>
        <div className="peak">
          <span className="peak-n">{day.peakPeople}</span>
          <span className="muted small">most people at once</span>
        </div>
      </div>

      <div className="axis" aria-hidden>
        <span>6am</span><span>12pm</span><span>6pm</span>
      </div>
      <ul className="entries">
        {day.entries.map((e, i) => {
          const a = Math.max(0, Math.min(1, (minutes(e.start) - DAY_START) / span));
          const b = Math.max(a + 0.012, Math.min(1, (minutes(e.end) - DAY_START) / span));
          return (
            <li key={i}>
              <div className="entry-top">
                <span className="time">{fmtRange(e.start, e.end)}</span>
                <span className="counts">
                  <b>{e.people}</b> people · <b>{e.peopleWithDogs}</b> with dogs · <b>{e.dogs}</b> dogs
                </span>
              </div>
              <div className="track">
                <div className="seg" style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
