"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { changeCount, countRange, startCountHold, type CountName, type Counts } from "@/lib/counter";
import { locate, type LocationResult } from "@/lib/locate";
import Link from "next/link";
import {
  addDays, LIMITS, oldestVisitDate, parkToday, recentVisit, TEST_VISIT_MARKER, trimLeadingEmptyDays,
  VISIT_AGE_MESSAGE, visitCheck, visitDuration, visitTimes, visitWarnings,
} from "@/lib/park";
import { Icon, type IconName } from "./icons";
import DataExport from "./data-export";
import ParkHeader from "./park-header";
import TodayCoverage from "./today-coverage";
import { COVERAGE_START, COVERAGE_END, COVERAGE_GOAL, coverageImpact, hourLabel } from "@/lib/coverage";
import { usePawTrail } from "./paw-trail";
import TimePicker from "./time-picker";
import { fmtTime, minutes } from "@/lib/visit-time";
import { browserVisit, historyRefreshKey, trackAction } from "@/lib/browser-visit";
import { keepDraft, readDraft } from "@/lib/draft";
import { forget, recall, remember, type Contact } from "@/lib/remembered";
import { reportClientIssue } from "@/lib/client-errors";
import { PhotoGrid, PhotoPicker, type VisitPhotos } from "./visit-photos";
import { FeedbackButton, FeedbackDialog, type ReviewTarget } from "./feedback";

type Entry = { reportId: string; start: string; end: string; hasLocation: boolean; photos: string[]; qualityFlagged: boolean } & Partial<Counts>;
type Day = { date: string; reports: number; peakPeople?: number; peakPeopleWithDogs?: number; peakDogs?: number; entries: Entry[] };
type DaysResponse = { today: string; from: string; days: Day[] };

type LocState = { kind: "off" | "asking" } | LocationResult;
const locationHelp = {
  blocked: "Location access is blocked. Allow location for this site in your browser, then try again.",
  timeout: "Your phone didn’t find a location in time. Try again with a better signal.",
  unavailable: "Your device couldn’t find a location. Check that Location Services is on.",
  unsupported: "This browser can’t share a location. Open the secure link in Safari or another browser.",
};

function fmtRange(a: string, b: string) {
  return `${fmtTime(a)} – ${fmtTime(b)}`;
}

function fmtDate(iso: string, opts: Intl.DateTimeFormatOptions) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", opts);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

function currentView() {
  return location.hash === "#past" ? "past" : location.hash === "#coverage" ? "coverage" : "log";
}

const viewNames = { log: "Log a visit", coverage: "Coverage", past: "Past Days" };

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

  useEffect(() => {
    window.scrollTo(0, 0);
    if (view) document.title = view === "log" ? "Bayfront Park Count" : viewNames[view] + " · Bayfront Park Count";
  }, [view, visit]);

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
          <a href="#log" aria-current={!view || view === "log" ? "page" : undefined}
            onClick={() => { if (view !== "log") trackAction("log_open"); }}>
            <Icon name="log" /> Log a visit
          </a>
          <a href="#coverage" aria-current={view === "coverage" ? "page" : undefined}
            onClick={() => { maybeWalk(); if (view !== "coverage") trackAction("coverage_open"); }}>
            <Icon name="calendar" /> Coverage
          </a>
          <a href="#past" aria-current={view === "past" ? "page" : undefined}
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
              {/* Refresh history if a pending save finishes while it is open. */}
              {view === "past" && (
                <div className="stack history">
                  <DataExport />
                  <PastDays key={draft ? "draft" : "saved"} />
                </div>
              )}
            </>
          )}
        </main>
        <p className="privacy-note"><Icon name="lock" size={15} /> Notes, contact info, and coordinates stay private.</p>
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

type FormError = { field?: string; message: string };
type UndoWindow = { deadline: number; duration: number };

function visitDates(today: string, oldest: string) {
  const dates: string[] = [];
  for (let day = today; day >= oldest; day = addDays(day, -1)) dates.push(day);
  return dates;
}

function ReceiptImpact({ date, start, end }: { date: string; start: string; end: string }) {
  const [slots, setSlots] = useState<ReturnType<typeof coverageImpact>>([]);
  useEffect(() => {
    // Fetch public intervals separately so a failed or slow lookup never delays Undo.
    const controller = new AbortController();
    fetch("/api/days?days=1", { cache: "no-store", signal: controller.signal })
      .then(res => res.ok ? res.json() : Promise.reject())
      .then((data: DaysResponse) => {
        if (controller.signal.aborted || data.today !== date) return;
        const entries = data.days.find(day => day.date === date)?.entries ?? [];
        const published = entries.map(entry => ({ start: minutes(entry.start), end: minutes(entry.end) }));
        setSlots(coverageImpact(date, published, { start: minutes(start), end: minutes(end) }));
      })
      .catch(() => { /* Keep the general thank-you when coverage is unavailable. */ });
    return () => controller.abort();
  }, [date, start, end]);

  const reached = slots.some(slot => slot.reached);
  const partial = slots.length === 1 && slots[0].minutes < COVERAGE_GOAL;
  return (
    <div className="receipt-impact" role="status">
      {slots.length === 0 && <strong>Thanks for counting!</strong>}
      {slots.map(slot => (
        <strong key={slot.hour}>
          {slot.minutes >= COVERAGE_GOAL
            ? `${hourLabel(slot.hour)} is ${slot.reached ? "now " : ""}covered`
            : `${partial ? "" : hourLabel(slot.hour) + " · "}${slot.minutes} of ${COVERAGE_GOAL} minutes covered`}
        </strong>
      ))}
      <span>{!slots.length ? "Your report helps us understand how people use the park."
        : reached ? `Thanks! Your visit helped reach the ${COVERAGE_GOAL}-minute goal.`
        : partial ? `Thanks for helping cover ${hourLabel(slots[0].hour)}.`
        : "Thanks for helping us count today."}</span>
    </div>
  );
}

function LogForm({ view, onNewVisit, draft, setDraft, feedback }: {
  view: keyof typeof viewNames; onNewVisit: () => void; draft: boolean; setDraft: (draft: boolean) => void;
  feedback: React.RefObject<HTMLDialogElement | null>;
}) {
  const visible = view === "log";
  const [restored] = useState(readDraft);
  const [init] = useState(() => {
    const now = new Date();
    return { ...visitTimes(now), oldest: oldestVisitDate(now), now };
  });
  const [clock, setClock] = useState(init.now);
  const shortcuts = useMemo(() => [15, 30, 60].map(duration => ({
    duration, range: recentVisit(clock, duration),
  })), [clock]);
  const [today, setToday] = useState(init.date);
  const [oldest, setOldest] = useState(init.oldest);
  const [date, setDate] = useState(restored?.date ?? init.date);
  const [start, setStart] = useState(restored?.start ?? init.start);
  const [end, setEnd] = useState(restored?.end ?? init.end);
  const [counts, setCounts] = useState<Counts>(restored?.counts ?? { people: 0, peopleWithDogs: 0, dogs: 0 });
  const { people, peopleWithDogs: withDogs, dogs } = counts;
  const [countHint, setCountHint] = useState("");
  const [stepped, setStepped] = useState<CountName | null>(null);
  const [notes, setNotes] = useState(restored?.notes ?? "");
  const notesField = useRef<HTMLTextAreaElement>(null);
  const notesBefore = useRef("");
  const [panel, setPanel] = useState<"notes" | "contact" | null>(null);
  const testVisit = notes.includes(TEST_VISIT_MARKER);
  const locationDisclosure = "The public CSV shows whether your location falls inside the park. Only organizers see your coordinates.";
  const [photos, setPhotos] = useState<VisitPhotos>({ files: [], shared: false, busy: false });
  const [last] = useState(recall);
  const [contact, setContact] = useState<Contact>({ name: last.name, email: last.email, phone: last.phone });
  const [remembered, setRemembered] = useState(!!(last.name || last.email || last.phone || last.location));
  const [cleared, setCleared] = useState(false);
  const contactButton = useRef<HTMLButtonElement>(null);
  const hasContact = !!(contact.name.trim() || contact.email.trim() || contact.phone.trim());
  const [loc, setLoc] = useState<LocState>({ kind: "off" });
  // Share again once per visit if the last visit did, until the person decides otherwise.
  const shareAgain = useRef(last.location);
  const locationRequest = useRef<AbortController | null>(null);
  const locationNotice = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "saved" | "undoing" | "done">("idle");
  const [error, setError] = useState<FormError | null>(null);
  const receipt = useRef<HTMLHeadingElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const review = useRef<HTMLDialogElement>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const saveKey = useRef(restored?.saveKey ?? null);
  const [undoWindow, setUndoWindow] = useState<UndoWindow | null>(null);
  const [undoError, setUndoError] = useState("");
  const restoreSaveFocus = useRef(false);
  const saved = status === "saved" || status === "undoing";
  const sending = status === "sending";
  const expired = date < oldest;
  const photosToAdd = photos.files.length || restored?.photos || 0;
  const started = draft && !!(people || notes.trim() || photosToAdd
    || date !== init.date || start !== init.start || end !== init.end);

  // Phones often reload a background tab. Keep the visit until it is saved.
  useEffect(() => {
    keepDraft(started && !saved && status !== "done"
      ? { date, start, end, counts, notes, photos: photosToAdd, saveKey: saveKey.current } : null);
  }, [started, saved, status, date, start, end, counts, notes, photosToAdd]);

  useEffect(() => {
    if (!visible) review.current?.close();
    else if (warnings.length) review.current?.showModal();
  }, [visible, warnings]);

  // A phone may reopen this tab the next day. Keep any edited visit intact.
  useEffect(() => {
    if (status !== "idle" && status !== "done") return;
    function refresh() {
      if (document.hidden) return;
      if (status === "done") {
        if (currentView() !== "log") onNewVisit();
        return;
      }
      const now = new Date();
      const current = visitTimes(now);
      setClock(now);
      setOldest(oldestVisitDate(now));
      if (current.date === today) return;
      setToday(current.date);
      if (!draft) {
        setDate(current.date);
        setStart(current.start);
        setEnd(current.end);
        // A tap can attach a location before any edit. Don't carry it into a new day.
        locationRequest.current?.abort();
        setLoc({ kind: "off" });
        shareAgain.current = recall().location;
      }
    }
    if (status === "done" && currentView() !== "log") {
      onNewVisit();
      return;
    }
    window.addEventListener("hashchange", refresh);
    document.addEventListener("visibilitychange", refresh);
    const timer = status === "idle" ? window.setInterval(refresh, 60_000) : undefined;
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("hashchange", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [draft, status, today, onNewVisit]);

  useEffect(() => () => locationRequest.current?.abort(), []);

  // The receipt is already visible. Expiry only retires Undo.
  useEffect(() => {
    if (!undoWindow || status !== "saved" || undoError) return;
    function finish() {
      setStatus("done");
      setDraft(false);
    }
    const remaining = undoWindow.deadline - Date.now();
    const timer = window.setTimeout(finish, Math.max(0, remaining));
    const onResume = () => {
      if (!document.hidden && Date.now() >= undoWindow.deadline) finish();
    };
    document.addEventListener("visibilitychange", onResume);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onResume);
    };
  }, [status, undoWindow, undoError, setDraft]);

  useEffect(() => {
    if (visible && status === "idle" && restoreSaveFocus.current) {
      restoreSaveFocus.current = false;
      saveButton.current?.focus();
    }
  }, [status, visible]);

  useEffect(() => {
    if (saved && currentView() === "log") {
      const card = receipt.current?.closest("section");
      // A tall receipt can push the focused heading above the viewport when centered.
      const height = window.visualViewport?.height ?? window.innerHeight;
      card?.scrollIntoView({ block: card.getBoundingClientRect().height > height ? "start" : "center" });
      receipt.current?.focus({ preventScroll: true });
    }
  }, [saved]);

  useEffect(() => {
    if (panel) {
      const target = panel === "notes" ? "visit-notes" : "contact-info";
      document.getElementById(target)?.scrollIntoView({ block: "nearest" });
    }
  }, [panel]);

  useEffect(() => {
    if (loc.kind === "error" && currentView() === "log")
      locationNotice.current?.scrollIntoView({ block: "nearest" });
  }, [loc]);

  const requestLocation = () => {
    const request = new AbortController();
    locationRequest.current = request;
    setLoc({ kind: "asking" });
    const finish = (result: LocationResult) => {
      setLoc(result);
      trackAction(result.kind === "on" ? "location_shared" : `location_${result.reason}`);
      if (result.kind === "error") reportClientIssue(`location_${result.reason}`);
      // Denying access is a choice not to share. A weak signal is not.
      if (result.kind === "on") setRemembered(remember({ location: true }));
      else if (result.reason === "blocked") setRemembered(remember({ location: false }));
    };
    try {
      locate(navigator.geolocation, request.signal, finish);
    } catch {
      // Some private browsers restrict even reading the geolocation property.
      finish({ kind: "error", reason: "blocked" });
    }
  };

  const toggleLocation = () => {
    saveKey.current = null;
    setDraft(true);
    shareAgain.current = false;
    locationRequest.current?.abort();
    if (loc.kind === "on" || loc.kind === "asking") {
      trackAction(loc.kind === "on" ? "location_off" : "location_canceled");
      setLoc({ kind: "off" });
      setRemembered(remember({ location: false }));
    } else {
      trackAction(loc.kind === "error" ? "location_retry" : "location_on");
      requestLocation();
    }
  };

  // Wait for the first tap or typed change, so opening the page never asks for access.
  // Clicks end a press, so the browser's prompt can't interrupt a held count button.
  const resumeLocation = (e: React.SyntheticEvent) => {
    // Don't cover the camera or a phone's date picker with the browser's prompt.
    const skip = e.type === "click" ? ".photo-actions, [type=submit], [aria-disabled=true], select" : ".photo-actions";
    if (!shareAgain.current || (e.target as HTMLElement).closest(skip)) return;
    shareAgain.current = false;
    if (!recall().location) return; // Another tab may have turned it off.
    trackAction("location_remembered");
    requestLocation();
  };

  const forgetDetails = () => {
    saveKey.current = null;
    trackAction("details_forgotten");
    shareAgain.current = false;
    locationRequest.current?.abort();
    forget();
    setRemembered(false);
    setCleared(true);
    contactButton.current?.focus({ preventScroll: true });
    setContact({ name: "", email: "", phone: "" });
    setLoc({ kind: "off" });
    setError(null);
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status !== "idle" || photos.busy) return;
    const form = e.currentTarget;
    const confirmed = review.current?.open === true;
    if (confirmed) review.current?.close();
    const email = contact.email.trim();

    function invalid(field: string, message: string) {
      trackAction("save_invalid");
      setError({ field, message });
      const input = form.elements.namedItem(field) as HTMLElement;
      if (field === "email") setPanel("contact");
      requestAnimationFrame(() => {
        input.focus({ preventScroll: true });
        input.scrollIntoView({ block: "center" });
      });
    }

    if (!start || !end) return invalid(!start ? "start" : "end", "Enter both visit times.");
    const check = visitCheck(date, start, end, new Date());
    if (check.error && !(saveKey.current && check.error === VISIT_AGE_MESSAGE))
      return invalid(expired ? "date" : check.field, check.error);
    if (!people) return invalid("people", "Include at least one person in the total. Count yourself, too.");
    if (withDogs > people) return invalid("peopleWithDogs", "People with dogs can’t exceed the total number of people.");
    if (dogs && !withDogs) return invalid("dogs", "Count at least one person with a dog first.");
    if (withDogs && !dogs) return invalid("dogs", "Count at least one dog, or set People with dogs to 0.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return invalid("email", "Check your email address or leave it blank.");
    }

    const prompts = visitWarnings(check.duration, people, dogs);
    if (prompts.length && !confirmed) {
      setWarnings(prompts);
      return;
    }
    setStatus("sending");
    setError(null);
    setUndoError("");
    locationRequest.current?.abort();
    if (loc.kind === "asking") setLoc({ kind: "off" });
    try {
      saveKey.current ??= crypto.randomUUID();
      const entry = JSON.stringify({
        saveKey: saveKey.current,
        date, start, end, people, peopleWithDogs: withDogs, dogs, confirmed,
        name: contact.name, email, phone: contact.phone,
        location: loc.kind === "on" ? loc.loc : null,
        sharePhotos: photos.shared && !testVisit, notes, visit: browserVisit("save"),
      });
      const payload = new FormData();
      payload.set("entry", entry);
      photos.files.forEach(file => payload.append("photo", file, "photo.jpg"));
      const res = await fetch("/api/entries", {
        method: "POST",
        ...(photos.files.length
          ? { body: payload }
          : { body: entry, headers: { "content-type": "application/json" }, keepalive: true }),
      });
      if (!res.ok) {
        trackAction("save_failed");
        const j = await res.json().catch(() => ({}));
        setStatus("idle");
        if (j.error === VISIT_AGE_MESSAGE) return invalid(expired ? "date" : "start", VISIT_AGE_MESSAGE);
        setError({ message: j.error ?? "We couldn’t save your count. Please try again." });
        return;
      }
      const { undoMs = 0 } = await res.json();
      setRemembered(remember(contact));
      const deadline = Date.now() + undoMs;
      setUndoWindow({ duration: undoMs, deadline });
      if (!testVisit) {
        // A new tab can reopen Past Days before this report becomes public.
        try { localStorage.setItem(historyRefreshKey, String(deadline)); } catch { /* Storage disabled. */ }
      }
      setStatus("saved");
    } catch {
      trackAction("save_failed");
      reportClientIssue(photos.files.length ? "upload_network" : "report_network");
      setError({ message: "We couldn’t confirm the save. Check your connection and try again." });
      setStatus("idle");
    }
  };

  const undoSave = async () => {
    if (status !== "saved" || !saveKey.current) return;
    setStatus("undoing");
    setUndoError("");
    try {
      const res = await fetch("/api/entries", {
        method: "POST", headers: { "content-type": "application/json" }, keepalive: true,
        body: JSON.stringify({ undo: true, saveKey: saveKey.current }),
      });
      if (res.status === 409) {
        setUndoError("The undo period ended. Your count is saved.");
        setStatus("done");
        setDraft(false);
        if (currentView() !== "log") location.hash = "#log";
        window.scrollTo(0, 0);
        return;
      }
      if (!res.ok || !(await res.json()).ok) throw new Error("Undo failed");
      saveKey.current = null;
      setUndoWindow(null);
      restoreSaveFocus.current = true;
      if (currentView() !== "log") location.hash = "#log";
      setStatus("idle");
    } catch {
      setUndoError("Couldn’t confirm Undo. Check your connection and retry.");
      setStatus("saved");
    }
  };

  if (saved || status === "done") {
    const showCoverage = !testVisit && date === today && minutes(start) < COVERAGE_END * 60 && minutes(end) > COVERAGE_START * 60;
    return (
      <>
        {showCoverage && saved && view === "coverage" && (
          <p className="coverage-pending" role="status">Your count will appear here when the Undo window closes.</p>
        )}
        <section className="card message visit-receipt" hidden={!visible}>
          <div className="badge"><Icon name="check" size={30} /></div>
          <h2 ref={receipt} tabIndex={-1}>{testVisit ? "Test visit saved" : "Count saved"}</h2>
          {status === "done" && undoError && <p role="alert">{undoError}</p>}
          <p>{fmtDate(date, { month: "long", day: "numeric" })} · {fmtRange(start, end)}</p>
          <p className="receipt">{plural(people, "person", "people")} · {withDogs} with dogs · {plural(dogs, "dog")}</p>
          {testVisit && <p>Only organizers can see this visit. It won’t appear in Past Days.</p>}
          {photos.files.length > 0 && (
            <p>{plural(photos.files.length, "photo")} {photos.shared && !testVisit ? "shared in Past Days" : "saved for organizers only"}</p>
          )}
          {showCoverage && <ReceiptImpact date={date} start={start} end={end} />}
          <a className="btn primary" href="#past" onClick={() => trackAction("past_open")}>See past days</a>
          {showCoverage && <a className="btn" href="#coverage" onClick={() => trackAction("coverage_open")}>See today’s coverage</a>}
          {saved && undoWindow && (
            <SaveToast windowInfo={undoWindow} testVisit={testVisit} onUndo={undoSave}
              busy={status === "undoing"} error={undoError} />
          )}
          <div className="receipt-feedback">
            <p><strong>How have you liked using this web app?</strong></p>
            <p>We’d love to hear your comments, feature requests, or bug reports.</p>
            <FeedbackButton dialog={feedback} receipt />
          </div>
        </section>
      </>
    );
  }

  const fieldError = (field: string) => error?.field === field;
  const edit = () => {
    saveKey.current = null;
    setDraft(true);
    setError(null);
  };
  const togglePanel = (name: "notes" | "contact") => {
    if (panel && panel !== name) trackAction(`${panel}_close`);
    trackAction(panel === name ? `${name}_close` : `${name}_open`);
    if (name === "notes" && panel !== "notes") {
      // Reveal and focus during the same tap so iOS can open the keyboard.
      flushSync(() => setPanel("notes"));
      notesField.current?.focus();
    } else {
      setPanel(panel === name ? null : name);
    }
  };
  const updateCount = (name: CountName, value: React.SetStateAction<number>, hint = "") => {
    edit();
    // Typed digits already have native feedback. Announce changes made from a button.
    setStepped(typeof value === "function" ? name : null);
    setCountHint(hint);
    setCounts(current => changeCount(current, name, value, LIMITS.maxCount));
  };
  const problem = <p className="error" role="alert" id="error">{error?.message}</p>;

  const saveLabel = photos.busy ? "Preparing photos…" : sending ? "Saving…"
    : loc.kind === "asking" ? "Save without location" : testVisit ? "Save test visit" : "Save count";
  const form = (
    <form id="log-form" hidden={!visible} onSubmit={submit} onClick={resumeLocation} onChange={e => { edit(); resumeLocation(e); }} noValidate>
      <span className="sr-only" role="status">{sending ? "Saving count…" : ""}</span>
      <fieldset disabled={sending} className="stack">
        <div className="card visit">
          <section className="when" aria-label="Visit date and time">
            <label className="picker date">
              <span><Icon name="calendar" size={15} /> Date</span>
              <Icon name="down" size={14} />
              <select name="date" value={date} onChange={e => { trackAction("date_change"); setDate(e.target.value); }}
                aria-invalid={fieldError("date")} aria-describedby={fieldError("date") ? "error" : undefined}>
                {expired && <option value={date} disabled>{shortDate(date)}</option>}
                {visitDates(today, oldest).map(day => {
                  const isToday = day === today;
                  const label = fmtDate(day, { month: "short", day: "numeric", weekday: isToday ? undefined : "short" });
                  return <option key={day} value={day}>{isToday ? `Today, ${label}` : label}</option>;
                })}
              </select>
            </label>
            <TimePicker name="start" label="From" value={start} date={date} invalid={fieldError("start")}
              onChange={next => { edit(); setStart(next); }} />
            <TimePicker name="end" label="To" value={end} date={date} invalid={fieldError("end")}
              onChange={next => { edit(); setEnd(next); }} />
            {date === today && (
              <section className="quick-durations" role="group" aria-label="Set a visit ending at the last five-minute mark">
                <span aria-hidden="true">Last</span>
                {shortcuts.map(({ duration, range }) => (
                  <button key={duration} type="button" disabled={!range}
                    aria-label={`Last ${duration} minutes`}
                    aria-pressed={range?.start === start && range.end === end}
                    onClick={() => {
                      const now = new Date();
                      const next = recentVisit(now, duration);
                      if (!next || next.date !== date) return;
                      edit();
                      setClock(now);
                      setStart(next.start);
                      setEnd(next.end);
                    }}>
                    {duration} min
                  </button>
                ))}
                <span className="sr-only" role="status">{fmtRange(start, end)}</span>
              </section>
            )}
            {date <= oldest && !error && <p className="time-hint">{VISIT_AGE_MESSAGE}</p>}
            {date === today && end <= start && !error && (
              <p className="time-hint" role="status">When you finish counting, open “To” and tap Now.</p>
            )}
            {(fieldError("date") || fieldError("start") || fieldError("end")) && problem}
          </section>
          <section className="tally">
            <header>
              <h2>Who did you see?</h2>
              <p className="hint" id="tally-hint">Count everyone already here <em>and everyone who passes through</em>. Include yourself.</p>
            </header>
            {counterFields.map(field => (
              <Counter key={field.name} {...field} counts={counts} onChange={updateCount}
                invalid={fieldError(field.name)} onHint={setCountHint} />
            ))}
            <p id="count-help" className="count-help" role="status">
              <Icon name={countHint ? "message" : "keyboard"} size={17} />
              {countHint || <>
                <span aria-hidden="true">Tap to type · Hold +/− to repeat</span>
                <span className="sr-only">Tap a number to type. Hold plus or minus to repeat.</span>
              </>}
            </p>
            <span className="sr-only" role="status" aria-atomic="true">
              {stepped && `${counterFields.find(field => field.name === stepped)?.label} ${counts[stepped]}`}
            </span>
            {counterFields.some(field => fieldError(field.name)) && problem}
          </section>
        </div>

        <section className="card extras" aria-label="Optional details">
          <PhotoPicker value={photos} testVisit={testVisit} onChange={next => { edit(); setPhotos(next); }} />
          <button type="button" className="extra-button" aria-controls="visit-notes" aria-expanded={panel === "notes"}
            onClick={() => togglePanel("notes")}>
            <Icon name="note" size={19} /> {testVisit ? "Test visit" : "Visit notes"}
            {notes.trim() && panel !== "notes" && <span className="sr-only"> added</span>}
            <Icon name={notes.trim() && panel !== "notes" ? "check" : "down"} size={15} />
          </button>
          <button type="button" ref={contactButton} className="extra-button" aria-controls="contact-info" aria-expanded={panel === "contact"}
            onClick={() => togglePanel("contact")}>
            <Icon name={loc.kind === "on" ? "pin" : "user"} size={19} />
            {panel === "contact" ? "Contact & location" : loc.kind === "on" ? "Location attached"
              : loc.kind === "asking" ? "Finding location…" : loc.kind === "error" ? "Location failed" : "Contact & location"}
            {hasContact && panel !== "contact" && <span className="sr-only">, contact details added</span>}
            <Icon name={hasContact && panel !== "contact" && loc.kind !== "asking" && loc.kind !== "error" ? "check" : "down"} size={15} />
          </button>
          <div className="contact" id="visit-notes" hidden={panel !== "notes"}>
            <label className="field">
              What did you notice?
              <textarea ref={notesField} name="notes" rows={3} value={notes}
                onFocus={() => { notesBefore.current = notes; }}
                onBlur={() => { if (notes.trim() && notes !== notesBefore.current) trackAction("notes_written"); }}
                onChange={e => {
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
          <div className="contact" id="contact-info" hidden={panel !== "contact"}>
            <p id="contact-hint" className="hint">Only organizers see your contact details. All fields are optional.</p>
            <label className="field">Name<input name="name" autoComplete="name" maxLength={120} aria-describedby="contact-hint"
              value={contact.name} onChange={e => setContact({ ...contact, name: e.target.value })} /></label>
            <label className="field">
              Email
              <input name="email" type="email" autoComplete="email" maxLength={200}
                value={contact.email} onChange={e => setContact({ ...contact, email: e.target.value })}
                aria-invalid={fieldError("email")} aria-describedby={fieldError("email") ? "error" : undefined} />
            </label>
            {fieldError("email") && problem}
            <label className="field">Phone<input name="phone" type="tel" autoComplete="tel" maxLength={40}
              value={contact.phone} onChange={e => setContact({ ...contact, phone: e.target.value })} /></label>
            <div className="switch-row">
              <span><Icon name="pin" /> Share current location</span>
              <button type="button" role="switch" aria-checked={loc.kind === "on" || loc.kind === "asking"}
                aria-label="Share current location" aria-describedby="location-status" onClick={toggleLocation} />
            </div>
            <div ref={locationNotice} className={loc.kind === "error" ? "location-notice" : "location-status"}>
              <p role="status" id="location-status" className="hint">
                {loc.kind === "asking" ? "Finding your location… Allow access if prompted." :
                  loc.kind === "on" ? (testVisit ? "Location attached to this private test visit."
                    : "Location attached. " + locationDisclosure) :
                  loc.kind === "error" ? locationHelp[loc.reason] :
                  testVisit ? "Only organizers can see this test visit." : locationDisclosure}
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
            <div className="remembered">
              <p className="hint" role="status">{cleared && !remembered && !hasContact ? "Saved details cleared."
                : "This device keeps these choices for your next visit."}</p>
              {remembered && <button type="button" onClick={forgetDetails}>Forget<span className="sr-only"> saved contact and location preferences</span></button>}
            </div>
          </div>
          {panel !== "contact" && loc.kind === "on" && !testVisit && (
            <div className="contact"><p className="hint">{locationDisclosure}</p></div>
          )}
        </section>
        {error && !error.field && problem}
        <button ref={saveButton} className="btn primary save" type="submit" disabled={photos.busy} aria-busy={sending || photos.busy}>
          {sending || photos.busy ? <span className="spinner" aria-hidden="true" /> :
            loc.kind !== "asking" && <Icon name="check" size={22} />}
          {saveLabel}
        </button>
      </fieldset>
    </form>
  );

  return (
    <>
      {visible && restored && (
        <div className="draft-notice">
          <p role="status">We kept your unfinished count.
            {restored.photos > 0 && !photos.files.length && " Please add your photos again."}</p>
          <button type="button" disabled={sending} onClick={() => { keepDraft(null); onNewVisit(); }}>Start over</button>
        </div>
      )}
      {visible && date === today && <TodayCoverage hint />}
      {form}
      <dialog className="card feedback" ref={review} onClose={() => setWarnings([])}
        aria-labelledby="review-title" aria-describedby="review-reasons">
        <div className="stack">
          <h2 id="review-title">Check your visit</h2>
          <div id="review-reasons">
            <p>{shortDate(date)} · {fmtRange(start, end)}</p>
            {warnings.map(message => <p key={message}>{message}</p>)}
          </div>
          <button type="button" className="btn" onClick={() => review.current?.close()}>Keep editing</button>
          <button type="submit" form="log-form" className="btn primary">
            {testVisit ? "Confirm and save test visit" : loc.kind === "asking" ? "Confirm and save without location" : "Confirm and save"}
          </button>
        </div>
      </dialog>
    </>
  );
}

function SaveToast({ windowInfo, testVisit, onUndo, busy, error }: {
  windowInfo: UndoWindow; testVisit: boolean; onUndo: () => void; busy: boolean; error: string;
}) {
  const toast = useRef<HTMLDivElement>(null);
  const [dismissed, setDismissed] = useState(false);
  const inlineUndo = useRef<HTMLButtonElement>(null);
  const { duration, deadline } = windowInfo;
  const [seconds, setSeconds] = useState(Math.ceil(duration / 1000));

  useEffect(() => {
    if (busy || error) return;
    const timer = window.setInterval(() => {
      setSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    }, 250);
    return () => window.clearInterval(timer);
  }, [deadline, busy, error]);

  function close() {
    flushSync(() => setDismissed(true));
    inlineUndo.current?.focus();
  }

  useEffect(() => {
    if (dismissed) return;
    function outside(event: MouseEvent) {
      // Let the same click reach the chosen receipt action.
      if (!toast.current?.contains(event.target as Node)) setDismissed(true);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && toast.current?.getClientRects().length) close();
    }
    document.addEventListener("click", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("click", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [dismissed]);

  if (dismissed) return <>
    {error && <p role="alert">{error}</p>}
    <button ref={inlineUndo} className="btn" type="button" disabled={busy} onClick={onUndo}>
      {busy ? "Undoing…" : error ? "Retry Undo" : <>Undo<span aria-hidden="true"> · {seconds}s</span></>}
    </button>
  </>;

  return (
    <div className="save-toast" ref={toast}>
      <div className="save-toast-content">
        <div id="save-toast-message">
          {error ? <p role="alert">{error}</p> : busy ? <p role="status">Undoing…</p> : (
            <>
              <p><Icon name="check" size={22} /> {testVisit ? "Test visit saved" : "Count saved"}</p>
              <p aria-hidden="true">Undo to edit · {seconds}s</p>
              <span className="sr-only">Undo within {Math.ceil(duration / 1000)} seconds to edit.</span>
            </>
          )}
        </div>
        <button type="button" className="btn" onClick={onUndo} disabled={busy} aria-describedby="save-toast-message">
          {busy ? <span className="spinner" aria-label="Undoing" /> : error ? "Retry" : "Undo"}
        </button>
        <button type="button" className="toast-close" onClick={close} aria-label="Dismiss save notification">
          <Icon name="close" size={18} />
        </button>
      </div>
      <div className="save-toast-track" aria-hidden="true" hidden={busy || !!error}>
        <div className="save-toast-line" style={{ animationDuration: `${duration}ms` }} />
      </div>
    </div>
  );
}

function CountButton({ label, direction, disabled, step, explain }: {
  label: string; direction: 1 | -1; disabled: boolean; step: () => void; explain?: () => void;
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
    // Native disabled drops focus as soon as the count reaches a limit.
    <button type="button" aria-disabled={disabled} tabIndex={disabled && !explain ? -1 : undefined}
      aria-label={`${direction === 1 ? "One more" : "One fewer"}: ${label}`}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return;
        if (disabled) return;
        end(true);
        skipClick.current = false;
        const button = e.currentTarget;
        button.setPointerCapture(e.pointerId);
        const stop = startCountHold(() => {
          if (button.matches(':disabled, [aria-disabled="true"]') || !button.getClientRects().length) end(true);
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
        if (disabled) explain?.();
        else if (!skipClick.current || e.detail === 0) step();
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
    <div className="counter" onPointerDownCapture={() => { if (!max) onHint(upperHint); }}>
      <label htmlFor={name}><Icon name={icon} size={26} /> {label}</label>
      <div className="stepper">
        <CountButton label={label} direction={-1} step={() => step(-1)} disabled={value <= min}
          explain={min > 0 ? () => onHint(lowerHint) : undefined} />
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
          required={name === "people" || (name === "dogs" && counts.peopleWithDogs > 0)}
          aria-invalid={invalid} aria-describedby={invalid ? "error" : name === "people" ? "tally-hint count-help" : "count-help"}
        />
        <CountButton label={label} direction={1} step={() => step(1)} disabled={value >= max}
          explain={() => onHint(upperHint)} />
      </div>
    </div>
  );
}

function Loading({ history = false }: { history?: boolean }) {
  return (
    <div className="stack">
      <section className="card loading-card" role="status">
        <p className="loading-label">
          <span className="spinner" aria-hidden="true" />
          {history ? "Loading past days…" : "Loading park counts…"}
        </p>
        {history && (
          <div className="loading-chart skeleton" aria-hidden="true">
            {Array.from({ length: 14 }, (_, i) => <span key={i} />)}
          </div>
        )}
        {Array.from({ length: history ? 1 : 3 }, (_, i) => (
          <div key={i} aria-hidden="true" className="loading-row skeleton" />
        ))}
      </section>
      <div className="card loading-card" aria-hidden="true">
        <div className="loading-row skeleton" />
        {history && <div className="loading-row skeleton" />}
      </div>
    </div>
  );
}

// ---------- past days ----------

const DAY_MINUTES = 24 * 60;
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

function PastDays() {
  const [data, setData] = useState<DaysResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [metric, setMetric] = useState<Metric>("peakPeople");
  const [selected, setSelected] = useState<string | null>(null);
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
    let remaining;
    try {
      remaining = Number(localStorage.getItem(historyRefreshKey)) - Date.now();
    } catch { return; }
    if (remaining > 0 && remaining <= 10_000) {
      const timer = window.setTimeout(() => setAttempt(n => n + 1), remaining);
      return () => window.clearTimeout(timer);
    }
  }, []);

  useEffect(() => {
    const request = new AbortController();
    const opened = parkToday();
    fetch("/api/days?days=30", { cache: "no-store", signal: request.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((j: DaysResponse) => {
        if (request.signal.aborted) return;
        setError(null);
        setData(j);
        setSelected(date => date && date >= addDays(j.today, -13) ? date : null);
      })
      .catch(() => {
        if (request.signal.aborted) return;
        reportClientIssue("past_days_load");
        setError("Couldn’t load past days.");
      });
    // A tab left open overnight needs a fresh response with yesterday’s counts.
    const refresh = () => {
      if (!document.hidden && parkToday() !== opened) setAttempt(n => n + 1);
    };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      request.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [attempt]);

  const retry = () => {
    trackAction("past_retry");
    setError(null);
    setData(null);
    setAttempt((n) => n + 1);
  };

  if (error) {
    return (
      <section className="card message">
        <h2><span role="alert">{error}</span></h2>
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

  return (
    <>
      <Chart data={data} metric={metric} setMetric={setMetric} selected={selected} select={setSelected} />
      {data.days.some(day => day.entries.some(entry => entry.qualityFlagged)) && (
        <p className="count-note flag-legend">
          <Icon name="flagFilled" size={16} /> A red flag marks a report with questionable data quality.
        </p>
      )}
      {data.days.filter(day => !selected || day.date === selected).map((d) => (
        <DayCard key={selected ? "selected-" + d.date : d.date} day={d} today={data.today} metric={metric}
          selected={!!selected} openReview={openReview} />
      ))}
      {report && <FeedbackDialog dialog={reviewDialog} report={report} onClose={() => setReport(null)} />}
    </>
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
  const peak = activeCount == null ? undefined : active?.entries.find(entry => entry[metrics[metric].field] === activeCount);

  return (
    <section className="card chart-card">
      <div className="chart-head">
        <div>
          <h2>Highest counts</h2>
          <p className="hint">Largest single report each day</p>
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
              const label = !day ? "No reports" : count == null
                ? `${plural(day.reports, "report")} submitted, counts after midnight Pacific time`
                : `${peakLabel(count, metric)}, ${plural(day.reports, "report")}`;
              return (
                <li key={date} onPointerEnter={e => {
                  if (e.pointerType === "mouse") setPreview(day ? date : null);
                }}>
                  <button type="button" disabled={!day} aria-pressed={date === selected}
                    id={`peak-${date}`}
                    className={active?.date === date ? "highlight" : undefined}
                    onFocus={e => { if (e.currentTarget.matches(":focus-visible")) setPreview(date); }}
                    onBlur={() => setPreview(null)}
                    onClick={() => {
                      setPreview(null);
                      trackAction(date === selected ? "chart_clear" : "chart_day");
                      select(date === selected ? null : date);
                    }}>
                    <span className="sr-only">{shortDate(date)}, {label}</span>
                    {day && count == null ? (
                      <span className="chart-submitted"><Icon name="check" size={14} /></span>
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
        <Icon name={!active ? "calendar" : !peak ? "check" : metrics[metric].icon} size={23} />
        <div role="status" aria-atomic="true">
          <strong>
            {active ? fmtDate(active.date, { weekday: "short", month: "short", day: "numeric" })
              : `${shortDate(dates[0] ?? windowDates[0])} – ${shortDate(data.today)}`}
            {" · "}{plural(active?.reports ?? reports, "report")}
          </strong>
          {peak && activeCount != null ? (
            <span>{peakLabel(activeCount, metric)} · {fmtRange(peak.start, peak.end)}</span>
          ) : active ? <span>Counts appear after midnight.</span>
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
          Today’s counts appear at midnight PT so everyone can count independently.
        </p>
      )}
      <details className="chart-guide">
        <summary>How to interpret these counts <Icon name="down" size={16} /></summary>
        <p>Volunteers count each person and dog they see over their whole visit, including anyone who passes through.
          A report of 20 people could mean ten left before the next ten arrived.</p>
        <p>Each bar shows the highest count in one report for the group you chose. Longer visits can capture more people.
          People with dogs are included in the people count.</p>
        <p>Visits can overlap, so adding reports can count someone twice. A blank day means no reports.
          A zero means someone counted none. Flagged reports still count.</p>
      </details>
    </section>
  );
}

function ReportHint({ tipId, review }: { tipId: string; review?: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [open]);

  return (
    <span className={review ? "report-hint review-hint" : "report-hint flag-help"}
      onPointerEnter={event => { if (event.pointerType !== "touch") setOpen(true); }}
      onPointerLeave={event => { if (event.pointerType !== "touch") setOpen(false); }}>
      <button type="button" className={review ? "report-review" : "quality-flag"} aria-label={review ? undefined : "Report flag"}
        aria-haspopup={review ? "dialog" : undefined} aria-describedby={tipId}
        onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
        onClick={event => {
          event.currentTarget.focus({ preventScroll: true });
          setOpen(!review);
          review?.();
        }}>
        {review ? "Report" : <Icon name="flagFilled" size={16} />}
      </button>
      <span role="tooltip" id={tipId} hidden={!open}>
        {review ? "Reporting asks the organizers to review this entry for data quality."
          : "Flagged for questionable data quality."}
      </span>
    </span>
  );
}

function DayCard({ day, today, metric, selected, openReview }: {
  day: Day; today: string; metric: Metric; selected: boolean; openReview: (report: ReviewTarget) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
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
  const title = day.date === today ? "Today" : day.date === addDays(today, -1) ? "Yesterday"
    : fmtDate(day.date, { weekday: "long" });

  return (
    <section className={`card day-card${selected ? " selected" : ""}`}>
      <h2>
        <button className="day-head" aria-expanded={!collapsed}
          aria-controls={`reports-${day.date}`} onClick={() => { trackAction("day_toggle"); setCollapsed(!collapsed); }}>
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
            <span>12 AM</span>
            <span>6 AM</span>
            <span>Noon</span>
            <span>6 PM</span>
            <span>12 AM</span>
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
                    {entry.qualityFlagged && <ReportHint tipId={`flag-tip-${entry.reportId}`} />}
                    {entry.hasLocation && (
                      <span role="img" aria-label="Location attached" title="Location shared with organizers">
                        <Icon name="pin" size={16} />
                      </span>
                    )}
                  </span>
                  <span className="duration"><span className="sr-only">Duration </span>{durationLabel(visitDuration(day.date, entry.start, entry.end))}</span>
                  <div className="track" aria-hidden="true">
                    <div style={{ left: `${100 * start / DAY_MINUTES}%`, width: `${100 * span / DAY_MINUTES}%` }} />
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
                    </div>
                  )}
                  <ReportHint tipId={`review-tip-${entry.reportId}`} review={() => openReview({
                    id: entry.reportId, label: `${shortDate(day.date)} · ${timeRange}`,
                  })} />
                </div>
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
