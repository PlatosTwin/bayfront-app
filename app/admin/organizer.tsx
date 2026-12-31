"use client";

import { useEffect, useRef, useState } from "react";
import type { ReviewPhoto } from "@/lib/photo-review-types";
import { PhotoReview } from "./photo-review";
import Link from "next/link";
import { Icon } from "../icons";
import type { Coverage, Overview, Quality } from "@/lib/insights";
import { fullDate } from "@/lib/format";
import { sortValue } from "@/lib/report-sort";
import { sendAdmin } from "./send";
import { OverviewPanel, CoveragePanel, QualityPanel } from "./observations";
import type { ActionRow } from "@/lib/actions";
import { markPageStarted } from "@/lib/client-errors";
import { Activity, type Traffic } from "./activity";
import { HealthPanel, type Health } from "./health";
import { confirmLeaving, hasUnsavedEdits } from "./report-editor";
import { ReportRows, RecordsPanel, type Message, type Report } from "./records";
import { adminRequest, currentStep, linkedTarget, views, writeStep, type Load, type Open, type Target, type View } from "./target";

type Records = {
  access: "granted"; expiresAt: number; today: string; recentErrors: boolean;
  totals: Record<"publicReports" | "reports" | "feedback" | "archived" | "tests" | "unread" | "unresolved" | "pendingPhotos", number>;
} & (
  | { view: "overview"; summary: Overview }
  | { view: "coverage"; summary: Coverage }
  | { view: "quality"; summary: Quality; rows: Report[] }
  | { view: "activity"; rows: Traffic[]; actions: ActionRow[] }
  | { view: "photos"; rows: ReviewPhoto[] }
  | Health
  | ({ id: string | null; page: number; pages: number; matches: number } &
    ({ view: "reports"; rows: Report[] } | { view: "feedback"; rows: Message[] }))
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
      const res = await sendAdmin("POST", { password });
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

function Dashboard({ data, load, request, loading, step, open, refresh, savePhoto }: {
  savePhoto: (photo: ReviewPhoto) => void;
  data: Records; load: Load; request: Target; loading: string; step: number; open: Open; refresh: () => void;
}) {
  const openReport = (id: string) => open("Report", id);
  const { totals, today } = data;
  return <>
    <header className="admin-title">
      <h1 tabIndex={-1}>Organizer dashboard</h1>
      <p>{fullDate(today)} · Pacific time</p>
    </header>
    <nav className="admin-nav" aria-label="Organizer sections">
      {(Object.keys(views) as View[]).map(tab => (
        <button key={tab} type="button" aria-pressed={tab === request.view} onClick={() => load({ view: tab })}>
          {views[tab]}
          {tab === "photos" && totals.pendingPhotos > 0 && <span className="unread">{totals.pendingPhotos}<span className="sr-only"> to review</span></span>}
          {tab === "feedback" && totals.unread > 0 && <span className="unread">{totals.unread}<span className="sr-only"> unread</span></span>}
          {tab === "health" && <span className="status-dot" data-warning={data.recentErrors} role="img"
            aria-label={data.recentErrors ? "Recent server errors" : "No recent server errors"}
            title={data.recentErrors ? "Server errors in the last hour" : "No server errors recorded in the last hour"} />}
        </button>
      ))}
    </nav>
    <div className="sr-only" role="status" aria-atomic="true">
      {loading || `${views[data.view]}${"page" in data ? `, page ${data.page}` : ""}`}
    </div>
    {loading ? <p className="card loading-label"><span className="spinner" aria-hidden="true" />{loading}</p>
      : data.view === "overview" ? <OverviewPanel summary={data.summary} open={openReport} unread={totals.unread}
        openDay={(day, sort) => load({ view: "reports", reportType: "public", from: day, to: day, sort: sortValue(sort) })}
        pending={totals.unresolved} inbox={() => load({ view: "feedback" })} />
      : data.view === "photos" ? <PhotoReview key={step} rows={data.rows} onSave={savePhoto} refresh={() => load({ view: "photos" }, { history: "none" })} />
      : data.view === "coverage" ? <CoveragePanel summary={data.summary} today={today} />
      : data.view === "quality" ? <QualityPanel summary={data.summary} queue={request.queue ?? "open"}
        page={page => load({ ...request, opened: undefined, page })}
        change={queue => load({ view: "quality", queue, sort: request.sort }, { keep: true, history: "replace" })}>
        <ReportRows key={step} label="Review queue" rows={data.rows} request={request} load={load} open={open} refresh={refresh}
          matching={new Map(data.summary.rows.map(row => [row.id, row.matching]))} />
      </QualityPanel>
      : data.view === "activity" ? <Activity rows={data.rows} actions={data.actions} today={today} />
      : data.view === "health" ? <HealthPanel data={data} refresh={refresh} />
      : <RecordsPanel key={`${data.view}-${data.id}-${step}`} data={data} load={load} request={request} open={open} refresh={refresh} />}
  </>;
}

export default function Organizer() {
  const [data, setData] = useState<Access | null>(null);
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState("Checking organizer access…");
  const [request, setRequest] = useState<Target>(() =>
    (typeof window === "undefined" ? null : currentStep()?.target) ?? linkedTarget());
  // Counts moves through browser history, so filters pick up the values of the step shown.
  const [step, setStep] = useState(0);
  const active = useRef<AbortController | null>(null);
  const failedLogout = useRef(false);
  // Where to put focus and scroll once the next result shows.
  const restore = useRef<{ row?: number; opened?: string; scroll?: number; signedIn?: boolean } | null>(null);

  function show(target: Target, keep: boolean) {
    active.current?.abort();
    setLoading(keep ? "" : `Loading ${views[target.view].toLowerCase()}…`);
    setProblem("");
    setRequest({ ...target });
  }

  const load: Load = (target, { keep = false, history = "push" } = {}) => {
    if (history !== "none" && !confirmLeaving()) return;
    if (history === "push") {
      // Remember this place for Back, including the row being read.
      const opened = document.activeElement?.closest<HTMLElement>(".record-row")?.dataset.id;
      writeStep("replace", { ...request, opened }, window.scrollY);
    }
    if (history !== "none") writeStep(history, target);
    restore.current = {};
    show(target, keep);
    if (!keep) window.scrollTo(0, 0);
  };

  // Load the same list again after an update. The record may drop out of it.
  function refresh() {
    const rows = [...document.querySelectorAll(".record-row")];
    const row = rows.findIndex(item => item.contains(document.activeElement));
    restore.current = { row: Math.max(0, row) };
    show(request, true);
  }

  const open: Open = (kind, id, feedback) =>
    load({ view: kind === "Report" ? "reports" : "feedback", id, feedback, back: request.view });

  useEffect(markPageStarted, []);

  useEffect(() => {
    function move() {
      if (window.location.pathname !== "/admin") return;
      if (!confirmLeaving()) return writeStep("push", request);
      const saved = currentStep();
      const target = saved?.target ?? linkedTarget();
      restore.current = { opened: target.opened, scroll: saved?.scroll };
      setStep(n => n + 1);
      show(target, false);
    }
    function leave(event: BeforeUnloadEvent) {
      if (hasUnsavedEdits()) event.preventDefault();
    }
    window.addEventListener("popstate", move);
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("popstate", move);
      window.removeEventListener("beforeunload", leave);
    };
  }, [request]);

  useEffect(() => {
    if (!restore.current || (!data && !problem) || (loading && data?.access === "granted" && !problem)) return;
    const { row, opened, scroll, signedIn } = restore.current;
    restore.current = null;
    // A page change or a filtered-out record can remove the active control. Move to the
    // same place in the list, or to the section's tab.
    const lines = [...document.querySelectorAll<HTMLElement>(".record-line")];
    const rows = row === undefined ? [] : [lines[Math.min(row, lines.length - 1)]];
    const reopened = document.querySelector<HTMLElement>(`.record-row[data-id="${opened}"] .record-line`);
    reopened?.focus({ preventScroll: true });
    // Start at the title after sign-in. A focus ring on the first tab looks like a selection.
    if (signedIn) document.querySelector<HTMLElement>(".admin-title h1")?.focus();
    for (const control of [...rows,
      document.querySelector<HTMLElement>('.admin-nav [aria-pressed=true], .admin-login h1, .organizer .btn')]) {
      if (document.activeElement !== document.body) break;
      control?.focus({ preventScroll: scroll !== undefined });
    }
    if (scroll !== undefined) window.scrollTo(0, scroll);
  }, [data, loading, problem]);

  useEffect(() => {
    const next = new AbortController();
    active.current = next;
    const { params, headers } = adminRequest(request);
    fetch("/api/admin?" + params, { cache: "no-store", headers, signal: next.signal })
      .then(res => {
        if (!res.ok) throw Error();
        return res.json();
      })
      .then(result => {
        if (next.signal.aborted) return;
        setLoading("");
        setData(result.access === "granted" ? { ...result, expiresAt: Date.now() + result.seconds * 1000 } : result);
      })
      .catch(() => { if (!next.signal.aborted) setProblem("Couldn’t load the dashboard. Check your connection and try again. If the dashboard still doesn’t load, check the database and the Vercel logs."); });
    return () => next.abort();
  }, [request]);

  useEffect(() => {
    if (data?.access !== "granted") return;
    function lock() {
      active.current?.abort();
      setData({ access: "login" });
    }
    const timer = window.setTimeout(lock, data.expiresAt - Date.now());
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

  function savePhoto(photo: ReviewPhoto) {
    setData(current => {
      if (current?.access !== "granted" || current.view !== "photos") return current;
      const rows = current.rows.map(p => p.entry === photo.entry && p.position === photo.position ? photo : p);
      return { ...current, rows, totals: { ...current.totals, pendingPhotos: rows.filter(p => !p.reviewed).length } };
    });
  }

  async function signOut() {
    if (!confirmLeaving()) return;
    active.current?.abort();
    restore.current = {};
    setLoading("Signing out…");
    failedLogout.current = false;
    setData(null);
    setProblem("");
    try {
      const res = await fetch("/api/admin", { method: "DELETE" });
      if (!res.ok) throw Error();
      writeStep("replace", { view: "overview" });
      setRequest({ view: "overview" });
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
        <Link href="/#log" onClick={e => { if (!confirmLeaving()) e.preventDefault(); }}><Icon name="back" size={17} /> Bayfront Park Count</Link>
        {data?.access === "granted" && <button onClick={signOut}><Icon name="logout" size={16} /> Sign out</button>}
      </header>
      {problem ? <div className="card stack">
        <p role="alert">{problem}</p>
        <button className="btn primary" onClick={() => failedLogout.current ? signOut() : load(request, { history: "none" })}>Retry</button>
      </div> : !data ? <p className="card loading-label" role="status">
        <span className="spinner" aria-hidden="true" />{loading}
      </p>
        : data.access === "unavailable" ? <p className="card">Organizer sign-in hasn’t been set up yet.</p>
        : data.access === "granted" ? <Dashboard data={data} load={load} request={request} loading={loading}
          step={step} open={open} refresh={refresh} savePhoto={savePhoto} />
        : <SignIn onLogin={() => { setData(null); load(request, { history: "none" }); restore.current = { signedIn: true }; }} />}
    </main>
  );
}
