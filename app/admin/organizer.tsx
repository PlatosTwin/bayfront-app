"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icon } from "../icons";
import { PhotoGrid } from "../visit-photos";
import { INBOX_CATEGORIES } from "@/lib/park";
import type { Coverage, Overview, Quality } from "@/lib/insights";
import { Pages, parkDate, parkTimestamp, time } from "./charts";
import { OverviewPanel, CoveragePanel, QualityPanel } from "./observations";
import type { ActionRow } from "@/lib/actions";
import { Activity, type Traffic } from "./activity";
import { HealthPanel, type Health } from "./health";
import { EditHistory, ReportEditor } from "./report-editor";
import { RecordId } from "./record-id";
import { parseRef, type RecordKind } from "@/lib/record-ref";
import type { ReportEdit } from "@/lib/report-fields";

const views = { overview: "Overview", reports: "Reports", coverage: "Coverage", quality: "Data quality",
  activity: "Activity", feedback: "Feedback", health: "System health" };
type View = keyof typeof views;
type ReportFilters = { reportType: string; reportFlag: string; sort: string };
type Target = { view: View; page?: number; status?: string; category?: string; id?: string;
  // Kept in the browser: where Back returns, and the message that led to a report.
  back?: Target; feedback?: string } & Partial<ReportFilters>;
type Open = (kind: RecordKind, id: string, feedback?: string) => void;
type Load = (target: Target, preserveScroll?: boolean) => void;
type Report = {
  id: string; created_at: string; visit_date: string; start_time: string; end_time: string;
  people: number; people_with_dogs: number; dogs: number; photos: number; shared: number;
  name: string | null; email: string | null; phone: string | null; notes: string | null;
  flags: string[]; quality_flagged: boolean; distance_m: number | null; is_test: boolean;
  revision: number; edits: ReportEdit[];
};
type Message = {
  id: string; category: string; created_at: string; email: string | null; message: string;
  is_read: boolean; resolved: boolean; archived: boolean; report_entry_id: string | null;
};
type Records = {
  access: "granted"; seconds: number; today: string; recentErrors: boolean;
  totals: Record<"reports" | "feedback" | "archived" | "tests" | "unread" | "unresolved", number>;
} & (
  | { view: "overview"; summary: Overview }
  | { view: "coverage"; summary: Coverage }
  | { view: "quality"; summary: Quality }
  | { view: "activity"; rows: Traffic[]; actions: ActionRow[] }
  | Health
  | ({ view: "reports"; rows: Report[]; page: number; pages: number; id: string | null; matches: number } & ReportFilters)
  | { view: "feedback"; rows: Message[]; id: string | null; page: number; pages: number; status: string; category: string; matches: number }
);
type Access = Records | { access: "login" | "unavailable" };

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
        <h1 tabIndex={-1}>Organizer sign-in</h1>
        <p className="hint">Review park counts, visitor feedback, and site activity.</p>
        <form className="stack" onSubmit={submit}>
          <input type="hidden" name="username" autoComplete="username" value="Bayfront organizer" />
          <label className="field">Password
            <input type="password" name="password" required maxLength={256} autoComplete="current-password"
              aria-describedby={error ? "login-error" : undefined} onChange={() => { if (error) setError(""); }} />
          </label>
          {error && <p role="alert" className="error" id="login-error">{error}</p>}
          <button aria-disabled={busy} aria-busy={busy} className="btn primary">
            {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="lock" size={17} />}
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </section>
  );
}

function ReportCard({ report: r, feedback, open, onFlagChange, refresh }: {
  report: Report; feedback?: string; open: Open; onFlagChange: () => void; refresh: () => void;
}) {
  const [flagged, setFlagged] = useState(r.quality_flagged);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState("");
  const editButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const contact = [r.name, r.email, r.phone].filter(Boolean);

  useEffect(() => {
    if (editing || !returnFocus.current) return;
    returnFocus.current = false;
    editButton.current?.focus();
  }, [editing]);

  function closeEditor(message = "") {
    returnFocus.current = true;
    setSaved(message);
    setEditing(false);
  }

  async function changeFlag() {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      const res = await fetch("/api/admin", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: r.id, action: "set_quality_flag", flagged: !flagged }),
      });
      if (res.status === 401) {
        setProblem("Sign in again to update this report.");
        return;
      }
      if (!res.ok) throw Error();
      setFlagged((await res.json()).quality_flagged);
      onFlagChange();
    } catch {
      setProblem("Couldn’t update the report flag. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card record">
      <header>
        <h2>{parkDate.format(new Date(`${r.visit_date}T12:00:00Z`))}
          {r.is_test && <span className="test-label">Test data</span>}
          {r.edits.length > 0 && <span className="edited-label">Edited</span>}
        </h2>
        <span>{time(r.start_time)} – {time(r.end_time)}</span>
      </header>
      <RecordId kind="Report" id={r.id} />
      <div className="record-counts">
        <span><Icon name="people" size={18}/>{r.people} {r.people === 1 ? "person" : "people"}</span>
        <span><Icon name="walker" size={19}/>{r.people_with_dogs} with dogs</span>
        <span><Icon name="paw" size={17}/>{r.dogs} {r.dogs === 1 ? "dog" : "dogs"}</span>
        {r.distance_m !== null && <span><Icon name="pin" size={17}/>Location attached</span>}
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
        <PhotoGrid context={`Report #${r.id}`} photos={Array.from({ length: r.photos }, (_, i) => ({ entry: r.id, position: i + 1 }))} />
      </section>}
      <details>
        <summary>{contact.length ? "Contact & report details" : "Report details"}<Icon name="down" size={17} /></summary>
        {contact.length > 0 && <p>{contact.join(" · ")}</p>}
        <p>Submitted {parkTimestamp.format(new Date(r.created_at))}</p>
        {r.distance_m !== null && <p>{r.distance_m.toLocaleString("en-US")} m from park center</p>}
        {r.flags.length > 0 && <p>Review · {r.flags.map(f => f.replaceAll("_", " ")).join(", ")}</p>}
      </details>
      {r.edits.length > 0 && <details>
        <summary>Edit history ({r.edits.length})<Icon name="down" size={17} /></summary>
        <EditHistory edits={r.edits} open={id => open("Feedback", id)} />
      </details>}
      {editing && <ReportEditor report={r} feedback={feedback} onClose={() => closeEditor()} onConflict={refresh}
        onSaved={() => { closeEditor("Changes saved"); refresh(); }} />}
      <div className="record-actions">
        {!editing && <button type="button" className="text-action" ref={editButton}
          aria-label={`Edit report #${r.id}`} onClick={() => { setSaved(""); setEditing(true); }}>
          Edit report
        </button>}
        <span role="status" className="edit-status">{saved}</span>
        <button type="button" className="text-action" aria-disabled={busy} aria-busy={busy} onClick={changeFlag}>
          <Icon name={flagged ? "flagFilled" : "flag"} size={17} />
          {flagged ? "Remove quality flag" : "Flag for questionable data quality"}
        </button>
        <span role="status" className="quality-flag">{flagged ? "Flagged for questionable data quality" : ""}</span>
      </div>
      {problem && <p role="alert" className="error">{problem}</p>}
    </article>
  );
}

function FeedbackCard({ message: m, refresh, open }: { message: Message; refresh: () => void; open: Open }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const reportId = m.report_entry_id;
  async function change(action: string) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      const res = await fetch("/api/admin", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: m.id, action }),
      });
      if (!res.ok && res.status !== 401) throw Error();
      refresh();
    } catch {
      setProblem("Couldn’t update the message. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="card record feedback-card" data-unread={!m.is_read}>
      <header>
        <h2>{m.category}
          {!m.is_read && <mark>Unread</mark>}
          {m.resolved && <mark className="resolved">Resolved</mark>}
        </h2>
        <span>{parkTimestamp.format(new Date(m.created_at))}</span>
      </header>
      <RecordId kind="Feedback" id={m.id} />
      <p>{m.message}</p>
      {m.email && <p className="record-email">{m.email}</p>}
      <div className="record-actions">
        {reportId && <button className="text-action" onClick={() => open("Report", reportId, m.id)}>
          View report #{reportId} →
        </button>}
        <button className="text-action" aria-disabled={busy} onClick={() => change(m.is_read ? "unread" : "read")}>
          {m.is_read ? "Mark unread" : "Mark read"}
        </button>
        <button className="text-action" aria-disabled={busy} onClick={() => change(m.resolved ? "reopen" : "resolve")}>
          {m.resolved ? "Reopen" : "Resolve"}
        </button>
        <button className="text-action" aria-disabled={busy} onClick={() => change(m.archived ? "unarchive" : "archive")}>
          {m.archived ? "Unarchive" : "Archive"}
        </button>
      </div>
      {problem && <p role="alert" className="error">{problem}</p>}
    </article>
  );
}

function RecordsList({ data, load, request, onFlagChange, open }: {
  data: Extract<Records, { view: "reports" | "feedback" }>; load: Load; request: Target;
  onFlagChange: () => void; open: Open;
}) {
  const { view, totals, page, pages } = data;
  const reports = view === "reports";
  const target = reports ? {
    view, reportType: request.reportType ?? data.reportType, reportFlag: request.reportFlag ?? data.reportFlag,
    sort: request.sort ?? data.sort,
  }
    : { view, category: data.category, status: data.status };
  const back = request.back ?? { view };
  const reportTotal = totals.reports + totals.tests;
  return <>
    <div className="record-tools">
      {data.id
        ? <button className="text-action" onClick={() => load(back)}>← Back to {views[back.view]}</button>
        : reports ? <div className="filters">
          <select aria-label="Report type" className="admin-select" value={target.reportType}
            onChange={e => load({ ...target, reportType: e.target.value }, true)}>
            <option value="all">All report types</option>
            <option value="public">Public reports</option>
            <option value="test">Test reports</option>
          </select>
          <select aria-label="Quality flag" className="admin-select" value={target.reportFlag}
            onChange={e => load({ ...target, reportFlag: e.target.value }, true)}>
            <option value="all">Any flag status</option>
            <option value="flagged">Flagged</option>
            <option value="unflagged">Unflagged</option>
          </select>
          <select aria-label="Sort reports" className="admin-select" value={target.sort}
            onChange={e => load({ ...target, sort: e.target.value }, true)}>
            <option value="newest">Newest visit first</option>
            <option value="oldest">Oldest visit first</option>
            <option value="submitted">Newest submission first</option>
            <option value="people">Most people first</option>
            <option value="dogs">Most dogs first</option>
          </select>
          <span role="status">{data.matches} of {reportTotal} reports</span>
        </div>
        : <div className="filters">
          <select aria-label="Message status" className="admin-select" value={data.status}
            onChange={e => load({ ...target, status: e.target.value }, true)}>
            <option value="all">All messages</option><option value="unread">Unread</option>
            <option value="open">Unresolved</option><option value="resolved">Resolved</option>
            <option value="archived">Archived</option>
          </select>
          <select aria-label="Message category" className="admin-select" value={data.category}
            onChange={e => load({ ...target, category: e.target.value }, true)}>
            <option value="">All categories</option>
            {INBOX_CATEGORIES.map(type => <option key={type}>{type}</option>)}
          </select>
          <span role="status">{data.matches} of {data.status === "archived" ? totals.archived : totals.feedback}
            <span className="sr-only"> messages</span></span>
        </div>}
      <a href={reports ? "/api/export" : "/api/export?type=feedback"} download
        aria-label={reports ? "Export all CSV reports" : "Export all CSV feedback"}>
        <Icon name="download" size={17} /> Export all CSV
      </a>
    </div>
    <div className="stack">
      {reports ? data.rows.map(r => <ReportCard report={r} key={r.id} onFlagChange={onFlagChange} open={open}
        feedback={request.feedback} refresh={() => load(data.id ? request : { ...target, page }, true)} />)
        : data.rows.map(m => <FeedbackCard message={m} key={m.id} open={open}
          refresh={() => load(data.id ? request : { ...target, page }, true)} />)}
      {data.rows.length === 0 && (
        <div className="card record-empty">
          <Icon name={reports ? "log" : "message"} size={28} />
          <h2>{data.id ? `${reports ? "Report" : "Message"} unavailable`
            : reports ? reportTotal ? "No matching reports" : "No reports yet" : "No messages here"}</h2>
          <p className="hint">{data.id ? `${reports ? "Report" : "Feedback"} #${data.id} could not be found.`
            : reports ? reportTotal ? "Try changing the report filters." : "Visits will appear here when someone saves a count."
            : data.status === "archived" ? "Archived messages appear here."
            : totals.feedback ? "Choose another status or category."
            : totals.archived ? "Choose Archived to see older messages." : "New messages will appear here."}</p>
        </div>
      )}
    </div>
    <Pages page={page} pages={pages} change={n => load({ ...target, page: n })} />
  </>;
}

function OpenById({ open }: { open: Open }) {
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState("");
  function submit(event: React.FormEvent) {
    event.preventDefault();
    const ref = parseRef(value);
    if (!ref) return setProblem("Enter an ID such as Report #42 or Feedback #17.");
    setValue("");
    setProblem("");
    open(ref.kind, ref.id);
  }
  return (
    <form className="open-by-id" onSubmit={submit}>
      <input aria-label="Report or feedback ID" placeholder="Report #42 or Feedback #17" value={value} maxLength={40}
        autoComplete="off" aria-describedby={problem ? "open-problem" : undefined}
        onChange={e => { setValue(e.target.value); setProblem(""); }} />
      <button className="text-action">Open</button>
      {problem && <p role="alert" className="error" id="open-problem">{problem}</p>}
    </form>
  );
}

function Dashboard({ data, load, request, loading, onFlagChange }: {
  data: Records; load: Load; request: Target; loading: string; onFlagChange: () => void;
}) {
  const open: Open = (kind, id, feedback) =>
    load({ view: kind === "Report" ? "reports" : "feedback", id, feedback, back: request });
  const openReport = (id: string) => open("Report", id);
  const { totals, today } = data;
  return <>
    <header className="admin-title">
      <h1>Organizer dashboard</h1>
      <p>{parkDate.format(new Date(today + "T12:00:00Z"))} · Pacific time</p>
    </header>
    <nav className="admin-nav" aria-label="Organizer sections">
      {(Object.keys(views) as View[]).map(tab => (
        <button key={tab} type="button" aria-pressed={tab === request.view} onClick={() => load({ view: tab })}>
          {views[tab]}
          {tab === "feedback" && totals.unread > 0 && <span className="unread">{totals.unread}<span className="sr-only"> unread</span></span>}
          {tab === "health" && <span className="status-dot" data-warning={data.recentErrors} role="img"
            aria-label={data.recentErrors ? "Recent server errors" : "No recent server errors"}
            title={data.recentErrors ? "Server errors in the last hour" : "No server errors recorded in the last hour"} />}
        </button>
      ))}
    </nav>
    <OpenById open={open} />
    <div className="sr-only" role="status" aria-atomic="true">
      {loading || `${views[data.view]}${"page" in data ? `, page ${data.page}` : ""}`}
    </div>
    {loading ? <p className="card loading-label"><span className="spinner" aria-hidden="true" />{loading}</p>
      : data.view === "overview" ? <OverviewPanel summary={data.summary} open={openReport} unread={totals.unread}
        pending={totals.unresolved} inbox={() => load({ view: "feedback" })} />
      : data.view === "coverage" ? <CoveragePanel summary={data.summary} today={today} />
      : data.view === "quality" ? <QualityPanel summary={data.summary} open={openReport} page={page => load({ view: "quality", page })} />
      : data.view === "activity" ? <Activity rows={data.rows} actions={data.actions} today={today} />
      : data.view === "health" ? <HealthPanel data={data} refresh={() => load(request, true)} />
      : <RecordsList key={`${data.view}-${data.id}`} data={data} load={load} request={request} onFlagChange={onFlagChange} open={open} />}
  </>;
}

// Alert emails link to one record, such as /admin?report=42.
function linkedRecord(): Target | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  for (const kind of ["report", "feedback"] as const) {
    const ref = parseRef(params.get(kind) ?? "", kind === "report" ? "Report" : "Feedback");
    if (ref) return { view: kind === "report" ? "reports" : "feedback", id: ref.id };
  }
  return null;
}

export default function Organizer() {
  const [data, setData] = useState<Access | null>(null);
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState("Checking organizer access…");
  const [linked] = useState(linkedRecord);
  const pendingLink = useRef(linked);
  const [request, setRequest] = useState<Target>(linked ?? { view: "overview" });
  const active = useRef<AbortController | null>(null);
  const failedLogout = useRef(false);
  const restoreFocus = useRef(false);

  const load: Load = (target, preserveScroll = false) => {
    active.current?.abort();
    restoreFocus.current = true;
    setLoading(preserveScroll ? "" : `Loading ${views[target.view].toLowerCase()}…`);
    setProblem("");
    setRequest({ ...target });
    if (!preserveScroll) window.scrollTo(0, 0);
  };

  function refreshFlagFilter() {
    setRequest(current => current.view === "reports" && !current.id && current.reportFlag && current.reportFlag !== "all"
      ? { ...current } : current);
  }

  useEffect(() => {
    if (!restoreFocus.current || (!data && !problem) || (loading && data?.access === "granted" && !problem)) return;
    restoreFocus.current = false;
    // A page change or a filtered-out record can remove the active control.
    if (document.activeElement === document.body) {
      document.querySelector<HTMLElement>('.admin-nav [aria-pressed=true], .admin-login h1, .organizer .btn')?.focus();
    }
  }, [data, loading, problem]);

  useEffect(() => {
    const next = new AbortController();
    active.current = next;
    const params = new URLSearchParams({ view: request.view });
    for (const [key, value] of Object.entries(request)) {
      if (value !== undefined && key !== "back" && key !== "feedback") params.set(key, String(value));
    }
    fetch("/api/admin?" + params, { cache: "no-store", signal: next.signal })
      .then(res => {
        if (!res.ok) throw Error();
        return res.json();
      })
      .then(result => {
        if (next.signal.aborted) return;
        // The link has done its job once its record loads. A reload then starts at Overview.
        if (result.access === "granted" && pendingLink.current) {
          pendingLink.current = null;
          window.history.replaceState(null, "", "/admin");
        }
        setLoading("");
        setData(result);
      })
      .catch(() => { if (!next.signal.aborted) setProblem("Couldn’t reach the dashboard. Check your connection and retry. If this continues, check the database and Vercel logs."); });
    return () => next.abort();
  }, [request]);

  useEffect(() => {
    if (data?.access !== "granted") return;
    function lock() {
      active.current?.abort();
      setData({ access: "login" });
    }
    const timer = window.setTimeout(lock, data.seconds * 1000);
    function restore(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    function signedOut(event: StorageEvent) {
      if (event.key === "organizer-logout") lock();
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
    active.current?.abort();
    restoreFocus.current = true;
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
        <button className="btn primary" onClick={() => failedLogout.current ? signOut() : load(request)}>Retry</button>
      </div> : !data ? <p className="card loading-label" role="status">
        <span className="spinner" aria-hidden="true" />{loading}
      </p>
        : data.access === "unavailable" ? <p className="card">Organizer access hasn’t been configured yet.</p>
        : data.access === "granted" ? <Dashboard data={data} load={load} request={request} loading={loading}
          onFlagChange={refreshFlagFilter} />
        : <SignIn onLogin={() => { setData(null); load(pendingLink.current ?? { view: "overview" }); }} />}
    </main>
  );
}
