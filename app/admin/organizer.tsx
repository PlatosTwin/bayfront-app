"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "../icons";
import { PhotoGrid } from "../visit-photos";
import { addDays } from "@/lib/park";

const views = { reports: "Reports", feedback: "Feedback", activity: "Activity" };
type View = keyof typeof views;
type Report = {
  id: string; created_at: string; visit_date: string; start_time: string; end_time: string;
  people: number; people_with_dogs: number; dogs: number; photos: number; shared: number;
  name: string | null; email: string | null; phone: string | null; notes: string | null;
  flags: string[]; distance_m: number | null; is_test: boolean;
};
type Message = { id: string; category: string; created_at: string; email: string | null; message: string };
type Traffic = {
  day: string; qr: boolean; visits: number; started: number; completed: number; reports: number;
};
type Records = {
  access: "granted"; seconds: number; totals: Record<"reports" | "feedback" | "tests", number>;
} & (
  | { view: "activity"; today: string; rows: Traffic[] }
  | ({ page: number; pages: number } & ({ view: "reports"; rows: Report[] } | { view: "feedback"; rows: Message[] }))
);
type Access = Records | { access: "login" | "unavailable" };

const parkDate = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles",
});
const parkTimestamp = new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  timeZone: "America/Los_Angeles",
});

function time(value: string) {
  const hour = Number(value.slice(0, 2));
  return `${hour % 12 || 12}:${value.slice(3, 5)} ${hour < 12 ? "AM" : "PM"}`;
}

function SignIn({ onLogin }: { onLogin: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const password = data.get("password");
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/admin", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) return onLogin();
      setError((await res.json()).error ?? "Please try again.");
    } catch {
      setError("Couldn’t sign in. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <section className="card admin-login">
      <div className="admin-landscape" />
      <div className="admin-login-body">
        <h1>Organizer sign-in</h1>
        <p className="hint">Sign in to see reports, private photos and feedback.</p>
        <form className="stack" onSubmit={submit}>
          <input type="hidden" name="username" autoComplete="username" value="Bayfront organizer" />
          <label className="field">Password
            <input type="password" name="password" required maxLength={256} autoComplete="current-password" />
          </label>
          {error && <p role="alert" className="error">{error}</p>}
          <button disabled={busy} aria-busy={busy} className="btn primary">
            {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={17} />}
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </section>
  );
}

function ReportCard({ report: r }: { report: Report }) {
  const contact = [r.name, r.email, r.phone].filter(Boolean);
  return (
    <article className="card record">
      <header>
        <h2>{parkDate.format(new Date(`${r.visit_date}T12:00:00Z`))}
          {r.is_test && <span className="test-label">Test data</span>}
        </h2>
        <span>{time(r.start_time)} – {time(r.end_time)}</span>
      </header>
      <div className="record-counts">
        <span><Icon name="people" size={18}/>{r.people} {r.people === 1 ? "person" : "people"}</span>
        <span><Icon name="walker" size={19}/>{r.people_with_dogs} with dogs</span>
        <span><Icon name="paw" size={17}/>{r.dogs} {r.dogs === 1 ? "dog" : "dogs"}</span>
      </div>
      {r.notes && <div className="record-note">
        <strong><Icon name="note" size={16} /> Visit notes</strong>
        <p>{r.notes}</p>
      </div>}
      {r.photos > 0 && <section className="record-photos">
        <strong><Icon name="camera" size={17} />
          {r.photos} {r.photos === 1 ? "photo" : "photos"}
          <span className="privacy">{r.shared === r.photos ? "Public" : r.shared ? `${r.shared} public` : "Private"}</span>
        </strong>
        <PhotoGrid photos={Array.from({ length: r.photos }, (_, i) => ({ entry: r.id, position: i + 1 }))} />
      </section>}
      <details>
        <summary>{contact.length ? "Contact & report details" : "Report details"}<Icon name="down" size={17} /></summary>
        {contact.length > 0 && <p>{contact.join(" · ")}</p>}
        <p>Report #{r.id} · Submitted {parkTimestamp.format(new Date(r.created_at))}</p>
        {r.distance_m !== null && <p>{r.distance_m.toLocaleString("en-US")} m from park center</p>}
        {r.flags.length > 0 && <p>Review · {r.flags.map(f => f.replaceAll("_", " ")).join(", ")}</p>}
      </details>
    </article>
  );
}

function FeedbackCard({ message: m }: { message: Message }) {
  return (
    <article className="card record">
      <header><h2>{m.category}</h2><span>{parkTimestamp.format(new Date(m.created_at))}</span></header>
      <p>{m.message}</p>
      {m.email && <p className="record-email">{m.email}</p>}
    </article>
  );
}

function Activity({ rows, today }: { rows: Traffic[]; today: string }) {
  const [days, setDays] = useState(7);
  const from = addDays(today, 1 - days);
  const range = rows.filter(row => row.day >= from);
  const sum = (field: "visits" | "started" | "completed" | "reports", qr?: boolean) =>
    range.reduce((n, row) => n + (qr === undefined || row.qr === qr ? row[field] : 0), 0);
  const visits = sum("visits");
  const started = sum("started");
  const completed = sum("completed");
  const reports = sum("reports");
  const rate = visits ? Math.round(100 * completed / visits) : 0;
  const stages = [
    ["Unique visits", visits], ["Started a count", started], ["Saved a count", completed],
  ] as const;
  return (
    <section className="stack activity" aria-label="Site activity">
      <div className="card">
        <header>
          <h2>Site visits</h2>
          <select aria-label="Activity period" value={days} onChange={e => setDays(Number(e.target.value))}>
            <option value={1}>Today</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        </header>
        <div aria-live="polite">
          {visits ? (
            <>
              <div className="conversion">
                <strong>{rate}%</strong>
                <div><b>Completion rate</b>
                  <p>{visits - completed} {visits - completed === 1 ? "visit" : "visits"} without a saved count</p>
                </div>
              </div>
              <dl className="stages">
                {stages.map(([label, count]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <span aria-hidden="true"><i style={{ width: `${100 * count / visits}%` }} /></span>
                      <b>{count.toLocaleString()}</b>
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="activity-note">{reports.toLocaleString()} {reports === 1 ? "report" : "reports"} saved.
                A visit can include multiple reports.</p>
            </>
          ) : <p className="activity-note">No site visits recorded for this period yet.</p>}
        </div>
      </div>
      <div className="card">
        <h2>How people arrived</h2>
        <table>
          <thead><tr><th scope="col">Source</th><th scope="col">Visits</th><th scope="col">With a save</th></tr></thead>
          <tbody>
            {[true, false].map(qr => (
              <tr key={String(qr)}>
                <th scope="row">{qr ? "QR sign" : "Direct or other"}</th>
                <td>{sum("visits", qr).toLocaleString()}</td>
                <td>{sum("completed", qr).toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="activity-note">Only links from the new QR sign carry a tag. Older signs count as direct or other.</p>
      </div>
      <p className="activity-note">A visit starts when someone opens either public tab. Reloads in the same browser tab
        count once until 30 minutes of inactivity. Completion measures visits with at least one saved count.
        Dates use Pacific time. Test visits are excluded.</p>
    </section>
  );
}

function Dashboard({ data, load }: { data: Records; load: (view: View, page: number) => void }) {
  return (
    <>
      <h1>Organizer dashboard</h1>
      <nav className="tabs" aria-label="Organizer records">
        {(Object.keys(views) as View[]).map(tab => (
          <button key={tab} type="button" aria-pressed={tab === data.view} onClick={() => load(tab, 1)}>
            {views[tab]} {tab !== "activity" && <span>{data.totals[tab]}</span>}
          </button>
        ))}
      </nav>
      {data.view === "activity" ? <Activity rows={data.rows} today={data.today} /> : <RecordsList data={data} load={load} />}
    </>
  );
}

function RecordsList({ data, load }: {
  data: Exclude<Records, { view: "activity" }>; load: (view: View, page: number) => void;
}) {
  const { view, totals, page, pages } = data;
  const reports = view === "reports";
  return (
    <>
      <div className="record-tools">
        <span>{pages > 1 ? `Page ${page} of ${pages}` : "Newest first"}
          {reports && totals.tests > 0 && ` · ${totals.tests} ${totals.tests === 1 ? "test" : "tests"}`}
        </span>
        <a href={reports ? "/api/export" : "/api/export?type=feedback"} download
          aria-label={reports ? "Export all reports as CSV" : "Export all feedback as CSV"}>
          <Icon name="download" size={17} /> Export CSV
        </a>
      </div>
      <div className="stack">
        {data.view === "reports"
          ? data.rows.map(r => <ReportCard report={r} key={r.id} />)
          : data.rows.map(m => <FeedbackCard message={m} key={m.id} />)}
        {data.rows.length === 0 && (
          <div className="card record-empty">
            <Icon name={reports ? "log" : "message"} size={28} />
            <h2>{reports ? "No reports yet" : "No feedback yet"}</h2>
            <p className="hint">{reports ? "Visits will appear here when someone saves a count."
              : "Messages, issues and ideas will appear here."}</p>
          </div>
        )}
      </div>
      {pages > 1 && <nav className="record-pages" aria-label="Pages">
        <button className="btn" disabled={page === 1} onClick={() => load(view, page - 1)}>Previous</button>
        <span>{page} of {pages}</span>
        <button className="btn" disabled={page === pages} onClick={() => load(view, page + 1)}>Next</button>
      </nav>}
    </>
  );
}

export default function Organizer() {
  const [data, setData] = useState<Access | null>(null);
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState("Checking organizer access…");
  const [request, setRequest] = useState<{view: View; page: number}>({ view: "reports", page: 1 });
  const failedLogout = useRef(false);

  function load(view: View = "reports", page = 1) {
    setLoading(`Loading ${views[view].toLowerCase()}…`);
    setData(null);
    setProblem("");
    setRequest({ view, page });
    window.scrollTo(0, 0);
  }

  useEffect(() => {
    const next = new AbortController();
    fetch(`/api/admin?view=${request.view}&page=${request.page}`, { cache: "no-store", signal: next.signal })
      .then(res => {
        if (!res.ok) throw Error();
        return res.json();
      })
      .then(result => { if (!next.signal.aborted) setData(result); })
      .catch(() => { if (!next.signal.aborted) setProblem("Couldn’t load organizer records."); });
    return () => next.abort();
  }, [request]);

  useEffect(() => {
    if (data?.access !== "granted") return;
    const timer = window.setTimeout(() => setData({ access: "login" }), data.seconds * 1000);
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    function signedOut(event: StorageEvent) {
      if (event.key === "organizer-logout") setData({ access: "login" });
    }
    window.addEventListener("pageshow", restore);
    window.addEventListener("storage", signedOut);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("storage", signedOut);
    };
  }, [data]);

  async function signOut() {
    setLoading("Signing out…");
    failedLogout.current = false;
    setData(null);
    setProblem("");
    try {
      const res = await fetch("/api/admin", { method: "DELETE" });
      if (!res.ok) throw Error();
      setData({ access: "login" });
      try { localStorage.setItem("organizer-logout", String(Date.now())); } catch { /* Storage disabled. */ }
    } catch {
      failedLogout.current = true;
      setProblem("Couldn’t sign out. Check your connection and try again.");
    }
  }

  return (
    <main className="organizer">
      <header className="admin-bar">
        <Link href="/#log"><Icon name="back" size={17} /> Bayfront Park Count</Link>
        {data?.access === "granted" && <button onClick={signOut}><Icon name="logout" size={16} /> Sign out</button>}
      </header>
      {problem ? <div className="card stack">
        <p role="alert">{problem}</p>
        <button className="btn primary" onClick={() => failedLogout.current ? signOut() : load(request.view, request.page)}>Retry</button>
      </div> : !data ? <p className="card loading-label" role="status">
        <span className="spinner" aria-hidden="true" />{loading}
      </p>
        : data.access === "unavailable" ? <p className="card">Organizer access hasn’t been configured yet.</p>
        : data.access === "granted" ? <Dashboard data={data} load={load} />
        : <SignIn onLogin={() => load()} />}
    </main>
  );
}
