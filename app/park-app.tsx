"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { browserVisit, trackAction } from "@/lib/browser-visit";
import { markPageStarted } from "@/lib/client-errors";
import { readDraft } from "@/lib/draft";
import { useViewScroll } from "@/lib/view-scroll";
import { currentView, type View } from "@/lib/view";
import DataExport from "./data-export";
import { FeedbackButton, FeedbackDialog } from "./feedback";
import { Icon } from "./icons";
import { Loading } from "./loading-card";
import LogForm from "./log-form";
import ParkHeader from "./park-header";
import PastDays from "./past-days";
import { usePawTrail } from "./paw-trail";
import TodayCoverage from "./today-coverage";
import { WhatWeStore } from "./what-we-store";

function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

const viewNames: Record<View, string> = { log: "Log a visit", coverage: "Coverage", past: "Past Days" };

export default function ParkApp({ buildVersion }: { buildVersion: string }) {
  const view = useSyncExternalStore(subscribeHash, currentView, () => null);
  const { maybeWalk, trail } = usePawTrail();
  const main = useRef<HTMLElement>(null);
  const feedback = useRef<HTMLDialogElement>(null);
  const [visit, setVisit] = useState(0);
  const [draft, updateDraft] = useState(() => !!readDraft());
  const setDraft = useCallback((editing: boolean) => {
    if (editing) browserVisit("start");
    updateDraft(editing);
  }, []);
  const newVisit = useCallback(() => {
    if (currentView() === "log") main.current?.focus({ preventScroll: true });
    updateDraft(false);
    setVisit(key => key + 1);
  }, []);

  useEffect(markPageStarted, []);

  useEffect(() => {
    const opened = () => { if (document.visibilityState === "visible") browserVisit("open"); };
    const active = () => browserVisit("touch");
    opened();
    document.addEventListener("visibilitychange", opened);
    document.addEventListener("pointerdown", active, { passive: true });
    document.addEventListener("keydown", active);
    return () => {
      document.removeEventListener("visibilitychange", opened);
      document.removeEventListener("pointerdown", active);
      document.removeEventListener("keydown", active);
    };
  }, []);

  useViewScroll(view);
  // A new visit starts at the top. Another tab keeps its place.
  useLayoutEffect(() => {
    if (visit && currentView() === "log") window.scrollTo(0, 0);
  }, [visit]);

  useEffect(() => {
    if (view) document.title = view === "log" ? "Bayfront Park Count" : viewNames[view] + " · Bayfront Park Count";
  }, [view]);

  return (
    <>
      <a className="skip-link" href="#main" onClick={e => {
        // The hash selects the view. A skip link must not reset Past Days.
        e.preventDefault();
        main.current?.focus();
      }}>Skip to main content</a>
      <ParkHeader />
      {trail}
      <div className="shell">
        <nav className="tabs" aria-label="Park counts">
          <a href="#log" suppressHydrationWarning aria-current={!view || view === "log" ? "page" : undefined}
            onClick={() => { if (view !== "log") trackAction("log_open"); }}>
            <Icon name="log" /> Log a visit
          </a>
          <a href="#coverage" suppressHydrationWarning aria-current={view === "coverage" ? "page" : undefined}
            onClick={() => { maybeWalk(); if (view !== "coverage") trackAction("coverage_open"); }}>
            <Icon name="calendar" /> Coverage
          </a>
          <a href="#past" suppressHydrationWarning aria-current={view === "past" ? "page" : undefined}
            onClick={() => { maybeWalk(); if (view !== "past") trackAction("past_open"); }}>
            <Icon name="chart" /> Past Days
          </a>
        </nav>
        <main id="main" ref={main} tabIndex={-1} aria-label={viewNames[view ?? "log"]}>
          {view === null ? <Loading /> : (
            <>
              {/* Keep the opening time and unfinished report intact across tab changes. */}
              <LogForm key={visit} view={view} onNewVisit={newVisit} draft={draft} setDraft={setDraft} feedback={feedback} />
              {view === "coverage" && <TodayCoverage key={`coverage-${visit}`} />}
              {view === "past" && (
                <div className="stack history">
                  <DataExport />
                  <PastDays pending={draft} />
                </div>
              )}
            </>
          )}
        </main>
        <div className="privacy-line">
          <p className="privacy-note"><Icon name="lock" size={15} />Private: notes, contact info, coordinates.</p>
          <WhatWeStore />
        </div>
      </div>
      <footer className="foot">
        <div className="foot-links">
          <a href="https://www.savebayfrontdogpark.org/" target="_blank" rel="noopener noreferrer"
            aria-label="Save Bayfront Dog Park (opens in a new tab)" onClick={() => trackAction("park_link")}>
            Save Bayfront Dog Park <Icon name="external" size={15} />
          </a>
          <FeedbackButton dialog={feedback} />
        </div>
        <div className="foot-links foot-meta">
          <a className="github-link" href="https://github.com/PlatosTwin/bayfront-app"
            target="_blank" rel="noopener noreferrer" title="View source on GitHub"
            aria-label="View Bayfront Park Count on GitHub (opens in a new tab)"
            onClick={() => trackAction("github_link")}>
            <Icon name="github" size={15} />
          </a>
          <span aria-hidden="true" />
          <Link href="/admin" prefetch={false} className="admin-link"
            onClick={() => trackAction("admin_link")}>Admin</Link>
          <span aria-hidden="true" />
          <small className="build-version">Build {buildVersion}</small>
        </div>
      </footer>
      <FeedbackDialog dialog={feedback} />
    </>
  );
}
