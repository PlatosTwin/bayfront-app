import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { browserVisit, keepUndoDeadline, trackAction } from "@/lib/browser-visit";
import { reportClientIssue } from "@/lib/client-errors";
import { changeCount, type CountName, type Counts } from "@/lib/counter";
import { COVERAGE_END, COVERAGE_START } from "@/lib/coverage";
import { keepDraft, readDraft } from "@/lib/draft";
import { fmtDate, plural, shortDate } from "@/lib/format";
import { locate, type LocationResult } from "@/lib/locate";
import { STORAGE_NOTICE } from "@/lib/notice";
import {
  addDays, LIMITS, oldestVisitDate, recentVisit, TEST_VISIT_MARKER, VISIT_AGE_MESSAGE,
  visitCheck, visitTimes, visitWarnings, type VisitWarning,
} from "@/lib/park";
import { forget, recall, remember, remembers, type Contact } from "@/lib/remembered";
import { isEmail } from "@/lib/validate";
import { currentView, type View } from "@/lib/view";
import { fmtRange, fmtTime, minutes } from "@/lib/visit-time";
import { Counter, counterFields } from "./counter";
import { FeedbackButton } from "./feedback";
import { Icon } from "./icons";
import { PawParade } from "./paw-parade";
import TimePicker from "./time-picker";
import TodayCoverage from "./today-coverage";
import { ReceiptEnd, ReceiptImpact, type UndoWindow } from "./visit-receipt";
import { PhotoPicker, type VisitPhotos } from "./visit-photos";

// "later" means the last visit shared a location, so this one asks when it is saved.
type LocState = { kind: "off" | "later" | "asking" } | LocationResult;
const rememberedLocation = (): LocState => ({ kind: recall().location ? "later" : "off" });
// Don't hold up a save for long if the location prompt goes unanswered.
const LOCATION_WAIT_MS = 15_000;
const locationHelp = {
  blocked: "Location access is blocked. Allow location for this site in your browser, then try again.",
  timeout: "Your phone didn’t find a location in time. Try again with a better signal.",
  unavailable: "Your device couldn’t find a location. Check that Location Services is on.",
  unsupported: "This browser can’t share a location. Open this site in Safari or Chrome instead.",
};

type FormError = { field?: string; message: string };

function visitDates(today: string, oldest: string) {
  const dates: string[] = [];
  for (let day = today; day >= oldest; day = addDays(day, -1)) dates.push(day);
  return dates;
}

export default function LogForm({ view, onNewVisit, draft, setDraft, feedback }: {
  view: View; onNewVisit: () => void; draft: boolean; setDraft: (draft: boolean) => void;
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
  const locationDisclosure = "Everyone can see that you shared a location and whether that location was inside the park. Only organizers can see the exact location.";
  const locationLater = "We’ll add your location when you save your count. " + (testVisit ? "Only organizers can see this test visit." : locationDisclosure);
  const [photos, setPhotos] = useState<VisitPhotos>({ files: [], shared: false, busy: false });
  const [last] = useState(recall);
  const [contact, setContact] = useState<Contact>({ name: last.name, email: last.email, phone: last.phone });
  const [remembered, setRemembered] = useState(remembers);
  const [cleared, setCleared] = useState(false);
  const contactButton = useRef<HTMLButtonElement>(null);
  const hasContact = !!(contact.name.trim() || contact.email.trim() || contact.phone.trim());
  const [loc, setLoc] = useState<LocState>(rememberedLocation);
  const locationRequest = useRef<AbortController | null>(null);
  const locationNotice = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "saved" | "undoing" | "done">("idle");
  const [error, setError] = useState<FormError | null>(null);
  const receipt = useRef<HTMLHeadingElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const review = useRef<HTMLDialogElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [warnings, setWarnings] = useState<VisitWarning[]>([]);
  const saveKey = useRef(restored?.saveKey ?? null);
  // The photos last sent with that key, and whether any later choice still has to reach the report.
  const sentPhotos = useRef(photos);
  // A restored visit without photos may have had them removed after an earlier try.
  const photosChanged = useRef(!!restored?.saveKey && !restored.photos);
  const attempts = useRef(restored?.attempts ?? 0);
  const [savedPhotos, setSavedPhotos] = useState({ count: 0, shared: false });
  const [milestone, setMilestone] = useState<number | null>(null);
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
      ? { date, start, end, counts, notes, photos: photosToAdd, attempts: attempts.current, saveKey: saveKey.current } : null);
  }, [started, saved, status, date, start, end, counts, notes, photosToAdd]);

  useEffect(() => {
    if (!visible) review.current?.close();
    else if (warnings.length) {
      review.current?.showModal();
      // The first button can sit below the message at large text sizes. Start at the top.
      reviewHeading.current?.focus();
    }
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
        setLoc(rememberedLocation());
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
      // The Undo button is about to disappear, so keep the keyboard's place on this screen.
      if (document.activeElement?.closest(".save-toast")) receipt.current?.focus({ preventScroll: true });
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

  // Scroll before the new screen is drawn. Afterwards, it would flash at the old position.
  useLayoutEffect(() => {
    if (visible && status === "idle" && restoreSaveFocus.current) {
      restoreSaveFocus.current = false;
      saveButton.current?.focus();
    }
  }, [status, visible]);

  useLayoutEffect(() => {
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

  const requestLocation = (done?: (result: LocationResult) => void) => {
    const request = new AbortController();
    locationRequest.current = request;
    setLoc({ kind: "asking" });
    let settled = false;
    const finish = (result: LocationResult) => {
      settled = true;
      setLoc(result);
      trackAction(result.kind === "on" ? "location_shared" : `location_${result.reason}`);
      if (result.kind === "error") reportClientIssue(`location_${result.reason}`);
      // Denying access is a choice not to share. A weak signal is not.
      if (result.kind === "on") setRemembered(remember({ location: true }));
      else if (result.reason === "blocked") setRemembered(remember({ location: false }));
      done?.(result);
    };
    if (done) window.setTimeout(() => {
      if (settled || request.signal.aborted) return;
      request.abort();
      finish({ kind: "error", reason: "timeout" });
    }, LOCATION_WAIT_MS);
    try {
      locate(navigator.geolocation, request.signal, finish);
    } catch {
      // Some private browsers restrict even reading the geolocation property.
      finish({ kind: "error", reason: "blocked" });
    }
  };

  const sharing = loc.kind === "on" || loc.kind === "later" || loc.kind === "asking";
  const toggleLocation = () => {
    saveKey.current = null;
    setDraft(true);
    locationRequest.current?.abort();
    if (sharing) {
      trackAction(loc.kind === "on" ? "location_off" : "location_canceled");
      setLoc({ kind: "off" });
      setRemembered(remember({ location: false }));
    } else {
      trackAction(loc.kind === "error" ? "location_retry" : "location_on");
      requestLocation();
    }
  };

  const forgetDetails = () => {
    saveKey.current = null;
    trackAction("details_forgotten");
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
    if (email && !isEmail(email)) {
      return invalid("email", "Check your email address or leave it blank.");
    }

    const prompts = visitWarnings(check.duration, people, withDogs, dogs, `from ${fmtTime(start)} to ${fmtTime(end)}`);
    if (prompts.length && !confirmed) {
      setWarnings(prompts);
      return;
    }
    setStatus("sending");
    setError(null);
    setUndoError("");
    locationRequest.current?.abort();
    if (loc.kind === "asking") setLoc({ kind: "off" });
    let place = loc;
    try {
      // Set the key before the first wait, so the draft kept in this tab has it too.
      if (!saveKey.current) {
        saveKey.current = crypto.randomUUID();
        photosChanged.current = false;
      } else if (photos.shared !== sentPhotos.current.shared || photos.files.length !== sentPhotos.current.files.length
        || photos.files.some((file, i) => file !== sentPhotos.current.files[i])) photosChanged.current = true;
      sentPhotos.current = photos;
      attempts.current++;
      if (loc.kind === "later") {
        if (recall().location) {
          trackAction("location_remembered");
          // Save without a location if this fails. The receipt says so.
          place = await new Promise<LocationResult>(resolve => requestLocation(resolve));
        } else setLoc({ kind: "off" }); // Another tab turned it off.
      }
      const entry = JSON.stringify({
        saveKey: saveKey.current, photosChanged: photosChanged.current, attempt: attempts.current,
        date, start, end, people, peopleWithDogs: withDogs, dogs, confirmed,
        name: contact.name, email, phone: contact.phone,
        location: place.kind === "on" ? place.loc : null,
        sharePhotos: photos.shared && !testVisit, notes, visit: browserVisit("save"),
        storageNotice: STORAGE_NOTICE,
        ...(photos.files.length && { photoOrigins: photos.files.map(({ source, takenAt }) => ({ source, takenAt })) }),
      });
      const payload = new FormData();
      payload.set("entry", entry);
      photos.files.forEach(file => payload.append("photo", file.jpeg, "photo.jpg"));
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
      const { undoMs = 0, photos: kept, milestone } = await res.json();
      setMilestone(!testVisit && Number.isSafeInteger(milestone) && milestone > 0 && milestone % 100 === 0 ? milestone : null);
      // An earlier attempt may have saved the report with photos that this page no longer has.
      setSavedPhotos(kept ?? { count: photos.files.length, shared: photos.shared && !testVisit });
      setRemembered(remember(contact));
      const deadline = Date.now() + undoMs;
      setUndoWindow({ duration: undoMs, deadline });
      // A new tab can reopen Past Days before this report becomes public.
      if (!testVisit) keepUndoDeadline(deadline);
      setStatus("saved");
    } catch {
      trackAction("save_failed");
      reportClientIssue(photos.files.length ? "upload_network" : "report_network");
      setError({ message: "We can’t tell if your count was saved. Check your connection and save again. If you change nothing first, your visit won’t be added twice." });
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
        setUndoError("It’s too late to undo. Your count is saved.");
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
      setUndoError("We can’t tell if Undo worked. Check your connection and try again.");
      setStatus("saved");
    }
  };

  if (saved || status === "done") {
    const showCoverage = !testVisit && date === today && minutes(start) < COVERAGE_END * 60 && minutes(end) > COVERAGE_START * 60;
    return (
      <>
        {showCoverage && saved && view === "coverage" && (
          <p className="coverage-pending" role="status">Coverage will include your visit in a few seconds.</p>
        )}
        <section className="card message visit-receipt" hidden={!visible}>
          {milestone ? <PawParade milestone={milestone} heading={receipt} /> : <>
            <div className="badge"><Icon name="check" size={30} /></div>
            <h2 ref={receipt} tabIndex={-1}>{testVisit ? "Test visit saved" : "Count saved"}</h2>
          </>}
          {status === "done" && undoError && <p role="alert">{undoError}</p>}
          <p>{fmtDate(date, { month: "long", day: "numeric" })} · {fmtRange(start, end)}</p>
          <p className="receipt">{plural(people, "person", "people")} · {withDogs} with dogs · {plural(dogs, "dog")}</p>
          {loc.kind === "on" && <p>Location attached</p>}
          {loc.kind === "error" && <p>We saved your count without your location.</p>}
          {testVisit && <p>Only organizers can see this visit. It won’t appear in Past Days.</p>}
          {savedPhotos.count > 0 && (
            <p>{plural(savedPhotos.count, "photo")} {savedPhotos.shared ? "shared in Past Days" : "saved for organizers only"}</p>
          )}
          {showCoverage && <ReceiptImpact date={date} start={start} end={end} />}
          <a className="btn primary" href="#past" onClick={() => trackAction("past_open")}>See past days</a>
          {showCoverage && <a className="btn" href="#coverage" onClick={() => trackAction("coverage_open")}>See today’s coverage</a>}
          {undoWindow && (
            <ReceiptEnd windowInfo={undoWindow} onUndo={undoSave} ended={!saved || undoWindow.duration === 0}
              busy={status === "undoing"} error={undoError}>
              <p><strong>How have you liked using this web app?</strong></p>
              <p>Tell us what you like, what’s broken or what’s missing.</p>
              <FeedbackButton dialog={feedback} receipt />
            </ReceiptEnd>
          )}
        </section>
      </>
    );
  }

  const fieldError = (field: string) => error?.field === field;
  const editPhotos = () => {
    setDraft(true);
    setError(null);
  };
  // A change to anything but the photos makes this a different visit.
  const edit = () => {
    saveKey.current = null;
    editPhotos();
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

  const saveLabel = photos.busy ? "Preparing photos…" : sending ? (loc.kind === "asking" ? "Getting your location…" : "Saving…")
    : loc.kind === "asking" ? "Save without location" : testVisit ? "Save test visit" : "Save count";
  const form = (
    <form id="log-form" hidden={!visible} onSubmit={submit} onChange={edit} noValidate>
      <span className="sr-only" role="status">{sending ? (loc.kind === "asking" ? "Getting your location…" : "Saving count…") : ""}</span>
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
            {/* The shortcuts end now, so they fit today only. Keep their row on other dates. */}
            <div className="quick-row">
              <section className={date === today ? "quick-durations" : "quick-durations away"} role="group" aria-label="Set a visit ending at the last five-minute mark">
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
              {date !== today && <p className="time-hint">{date <= oldest ? VISIT_AGE_MESSAGE : "Tap From or To to set the times."}</p>}
            </div>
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
          <PhotoPicker value={photos} testVisit={testVisit} onChange={next => { editPhotos(); setPhotos(next); }} />
          <button type="button" className="extra-button" aria-controls="visit-notes" aria-expanded={panel === "notes"}
            onClick={() => togglePanel("notes")}>
            <Icon name="note" size={19} /> {testVisit ? "Test visit" : "Visit notes"}
            {notes.trim() && panel !== "notes" && <span className="sr-only"> added</span>}
            <Icon name={notes.trim() && panel !== "notes" ? "check" : "down"} size={15} />
          </button>
          <button type="button" ref={contactButton} className="extra-button" aria-controls="contact-info" aria-expanded={panel === "contact"}
            onClick={() => togglePanel("contact")}>
            <Icon name={loc.kind === "on" || loc.kind === "later" ? "pin" : "user"} size={19} />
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
            <label className="field">Name<input name="name" autoComplete="name" maxLength={LIMITS.name} aria-describedby="contact-hint"
              value={contact.name} onChange={e => setContact({ ...contact, name: e.target.value })} /></label>
            <label className="field">
              Email
              <input name="email" type="email" autoComplete="email" maxLength={LIMITS.email}
                value={contact.email} onChange={e => setContact({ ...contact, email: e.target.value })}
                aria-invalid={fieldError("email")} aria-describedby={fieldError("email") ? "error" : undefined} />
            </label>
            {fieldError("email") && problem}
            <label className="field">Phone<input name="phone" type="tel" autoComplete="tel" maxLength={LIMITS.phone}
              value={contact.phone} onChange={e => setContact({ ...contact, phone: e.target.value })} /></label>
            <div className="switch-row">
              <span><Icon name="pin" /> Share current location</span>
              <button type="button" role="switch" aria-checked={sharing}
                aria-label="Share current location" aria-describedby="location-status" onClick={toggleLocation} />
            </div>
            <div ref={locationNotice} className={loc.kind === "error" ? "location-notice" : "location-status"}>
              <p role="status" id="location-status" className="hint">
                {loc.kind === "later" ? locationLater :
                  loc.kind === "asking" ? "Finding your location… Allow access if prompted." :
                  loc.kind === "on" ? (testVisit ? "Location attached to this private test visit."
                    : "Location attached. " + locationDisclosure) :
                  loc.kind === "error" ? locationHelp[loc.reason] :
                  testVisit ? "Only organizers can see this test visit." : locationDisclosure}
              </p>
              {loc.kind === "error" && <>
                <p className="hint"><b>You can save your count without a location.</b></p>
                {loc.reason === "blocked" && <>
                  <p className="hint">On an iPhone, check these two settings:</p>
                  <ul className="hint">
                    <li><b>Safari’s setting for this site.</b> Tap the button at the left end of the address bar, then tap <b>•••</b> if you see it. Under <b>Website Settings</b>, set <b>Location</b> to <b>Allow</b>.</li>
                    <li><b>The iPhone’s own setting.</b> In the Settings app, open <b>Privacy &amp; Security</b>, then <b>Location Services</b>. Choose <b>Safari Websites</b> or your browser, then <b>While Using the App</b>.</li>
                  </ul>
                  <p className="hint">If <b>Try again</b> still doesn’t work, reload the page. Your count will come back, but you’ll need to add any photos again.</p>
                  <p className="hint">If you opened this site inside another app, open this site in Safari instead.</p>
                </>}
                <div><button type="button" onClick={toggleLocation}>Try again</button></div>
              </>}
            </div>
            <div className="remembered">
              <p className="hint" role="status">{cleared && !remembered && !hasContact ? "This browser no longer has your contact details, location choice or browser ID."
                : "This browser remembers your contact details and location choice for next time. Saving a count also gives this browser a random ID."}</p>
              {remembered && <button type="button" onClick={forgetDetails}>Forget<span className="sr-only"> saved contact details, location choice and browser ID</span></button>}
            </div>
          </div>
          {panel !== "contact" && (loc.kind === "later" || loc.kind === "on" && !testVisit) && (
            <div className="contact"><p className="hint">{loc.kind === "later" ? locationLater : locationDisclosure}</p></div>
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
      {visible && <TodayCoverage hint />}
      {form}
      <dialog className="card feedback" ref={review} onClose={() => setWarnings([])}
        aria-labelledby="review-title" aria-describedby="review-reasons">
        <div className="stack dialog-scroll">
          <h2 id="review-title" ref={reviewHeading} tabIndex={-1}>
            {warnings.length > 1 ? `Check ${warnings.length} things` : "Check your visit"}
          </h2>
          <div className="stack" id="review-reasons">
            <p>{shortDate(date)} · {fmtRange(start, end)}</p>
            <ul className="visit-warnings" role="list">
              {warnings.map(({ icon, message, detail }) => (
                <li key={icon}>
                  <span><Icon name={icon} size={22} /></span>
                  <div>
                    <p><strong>{message}</strong></p>
                    {detail && <p>{detail}</p>}
                    {icon === "user" && (
                      <p>As a reminder, please count everyone who is at the park when you arrive, <em>and everyone who passes through while you’re there</em>.</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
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
