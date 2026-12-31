import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Icon } from "../icons";
import { VisitConditions } from "../visit-conditions";
import { PhotoGrid } from "../visit-photos";
import { addDays, INBOX_CATEGORIES, LIMITS } from "@/lib/park";
import { fmtDate, fullDate, plural } from "@/lib/format";
import type { Conditions } from "@/lib/conditions";
import { fmtRange, fmtTime } from "@/lib/visit-time";
import { parseRef, reportLabel } from "@/lib/record-ref";
import { nextSort, parseSort, SORT_COLUMNS, sortOrder, sortValue, type SortColumn } from "@/lib/report-sort";
import { FLAG_LABELS, typoReason, type FeedbackErasure, type PhotoDetails, type ReportEdit } from "@/lib/report-fields";
import { Pages, parkFormat, parkTimestamp } from "./charts";
import { sendAdmin } from "./send";
import { EditHistory, EraseFeedbackForm, ErasureHistory, ReportEditor, savedName, saveName, StatusForm, statusLabel, type StatusChange } from "./report-editor";
import { RecordId } from "./record-id";
import { RecordList, RecordRow } from "./record-list";
import { adminRequest, views, type Load, type Open, type Target } from "./target";

export type Report = {
  id: string; label: string; related: Record<string, string>; created_at: string; visit_date: string; start_time: string; end_time: string;
  people: number; people_with_dogs: number; dogs: number; photos: number; shared: number;
  name: string | null; email: string | null; phone: string | null; notes: string | null;
  flags: string[]; quality_flagged: boolean; within_park: boolean | null; meters_outside: number | null; is_test: boolean;
  excluded: boolean; held: boolean; same_time: { id: string; dogs: number } | null;
  has_device_details: boolean; same_browser: { total: number; ids: string[] };
  photo_details: PhotoDetails[]; conditions: Conditions; revision: number; edits: ReportEdit[]; checked_by: string | null; checked_at: string | null;
};
export type Message = {
  id: string; category: string; created_at: string; email: string | null; message: string;
  is_read: boolean; resolved: boolean; archived: boolean; report_entry_id: string | null; report_label: string | null;
  has_device_details: boolean; erasures: FeedbackErasure[];
};
const isHeld = (r: Report) => r.held && !r.excluded;

function photoLine({ source, taken_at }: PhotoDetails, visitDate: string) {
  const added = `added with ${source === "camera" ? "Take photo" : "Add photos"}`;
  if (!taken_at) return `${added}, no date in the file`;
  const [date, time] = taken_at.split("T");
  return `${added}, taken ${fullDate(date)} at ${fmtTime(time)}${date < visitDate ? ", before the visit date" : ""}`;
}

// Clears a report from the review queue. Organizers share one password, so ask for a
// name once and reuse it, as the editor does.
function CheckReport({ report: r, refresh }: { report: Report; refresh: () => void }) {
  const [asking, setAsking] = useState(false);
  const [canceled, setCanceled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const checked = r.checked_at !== null;

  async function change(editor: string) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      const res = await sendAdmin("PATCH", { action: "set_checked", id: r.id, revision: r.revision, checked: !checked, editor });
      if (res.ok) {
        if (!checked) saveName(editor);
        setAsking(false);
        refresh();
      } else {
        setProblem(res.status === 401 ? "Sign in again to update this report."
          : (await res.json()).error ?? "Couldn’t update this report. Please try again.");
        if (res.status === 409) refresh();
      }
    } catch {
      setProblem("Couldn’t update this report. Please try again.");
    }
    setBusy(false);
  }

  return <>
    {asking && !checked ? <form className="check-name" onSubmit={event => {
      event.preventDefault();
      change(String(new FormData(event.currentTarget).get("checker") ?? ""));
    }} onKeyDown={event => {
      if (event.key !== "Escape") return;
      setCanceled(true); // Focus returns to the button.
      setAsking(false);
    }}>
      <input name="checker" className="admin-input" aria-label="Your name" placeholder="Your name" required autoFocus
        maxLength={LIMITS.name} autoComplete="name" />
      <button className="text-action" aria-disabled={busy}>Mark checked</button>
    </form> : <button type="button" className="text-action" aria-disabled={busy} aria-busy={busy} autoFocus={canceled}
      onClick={() => !checked && !savedName() ? setAsking(true) : change(savedName())}>
      <Icon name="check" size={17} /> {checked ? "Put back in review queue" : "Mark checked"}
    </button>}
    {problem && <p role="alert" className="error">{problem}</p>}
  </>;
}

export function ReportCard({ report: r, feedback, matching = [], open, refresh }: {
  report: Report; feedback?: string; matching?: string[]; open: Open; refresh: () => void;
}) {
  const flagged = r.quality_flagged;
  // The location and typing mistake lines give more detail than the flag names.
  const otherFlags = r.flags.filter(f => f !== "outside_park" && f !== "possible_typo");
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState("");
  const [changing, setChanging] = useState<StatusChange | null>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const returnFocus = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const hasContact = Boolean(r.name || r.email || r.phone);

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

  function closeStatus(message = "") {
    const from = changing;
    flushSync(() => { setChanging(null); setSaved(message); });
    // A saved change can remove the button that started it.
    (message ? editButton.current : actions.current?.querySelector<HTMLElement>(`[data-change=${from}]`))?.focus();
  }

  const canErase = hasContact || r.within_park !== null || r.has_device_details || r.edits.some(({ changes: c }) => c.name || c.email || c.phone);
  const statusChanges: StatusChange[] = r.is_test ? (canErase ? ["erase_contact"] : []) : [
    ...(r.held && !r.excluded ? ["approve_count" as const] : []),
    ...(r.shared > 0 ? ["hide_photos" as const] : []),
    r.excluded ? "restore" : "exclude",
    ...(canErase ? ["erase_contact" as const] : []),
  ];

  async function changeFlag() {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      const res = await sendAdmin("PATCH", { id: r.id, action: "set_quality_flag", flagged: !flagged });
      if (res.status === 401) {
        setProblem("Sign in again to update this report.");
        return;
      }
      if (!res.ok) throw Error();
      refresh();
    } catch {
      setProblem("Couldn’t update the report flag. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card record">
      <header>
        <h2>{fullDate(r.visit_date)}
          {r.is_test && <span className="test-label">Test data</span>}
          {r.excluded && <span className="test-label">Excluded</span>}
          {isHeld(r) && <span className="test-label">Awaiting approval</span>}
          {r.revision > 0 && <span className="edited-label">Edited</span>}
        </h2>
        <span>{fmtRange(r.start_time, r.end_time)}</span>
      </header>
      <RecordId kind="Report" id={r.label} />
      <div className="record-counts">
        <span><Icon name="people" size={18}/>{plural(r.people, "person", "people")}</span>
        <span><Icon name="walker" size={19}/>{r.people_with_dogs} with dogs</span>
        <span><Icon name="paw" size={17}/>{plural(r.dogs, "dog")}</span>
        {r.within_park !== null && <span><Icon name="pin" size={17}/>{r.within_park ? "Inside park" : "Outside park"}</span>}
      </div>
      <VisitConditions entry={r.conditions} visit={{ date: r.visit_date, start: r.start_time, end: r.end_time }}
        tipId={`mars-tip-${r.id}`} />
      {r.notes && <div className="record-note">
        <strong><Icon name="note" size={16} /> Visit notes</strong>
        <p>{r.notes}</p>
      </div>}
      {r.photos > 0 && <section className="record-photos">
        <strong><Icon name="camera" size={17} />
          {plural(r.photos, "photo")}
          <span className="privacy">{r.shared === r.photos ? "Public" : r.shared ? `${r.shared} public` : "Private"}</span>
        </strong>
        <PhotoGrid context={`Report #${r.label}`} photos={Array.from({ length: r.photos }, (_, i) => ({ entry: r.id, position: i + 1 }))} />
        {/* Photos sent before "What we store" mentioned this have no details. */}
        {r.photo_details.some(photo => photo.source) && <ul className="photo-details">
          {r.photo_details.map((photo, i) => photo.source &&
            <li key={i} data-older={!!photo.taken_at && photo.taken_at.slice(0, 10) < r.visit_date}>Photo {i + 1}: {photoLine(photo, r.visit_date)}</li>)}
        </ul>}
      </section>}
      <details open>
        <summary>{hasContact ? "Contact & report details" : "Report details"}<Icon name="down" size={17} /></summary>
        {hasContact && <p className="record-contact">
          {r.name && <span>{r.name}</span>}
          {r.email && <a href={`mailto:${r.email}`}>{r.email}</a>}
          {r.phone && <a href={`tel:${r.phone.replace(/[^\d+]/g, "")}`}>{r.phone}</a>}
        </p>}
        <p>Submitted {parkTimestamp.format(new Date(r.created_at))}</p>
        <p>{r.within_park === null ? "No location shared" : r.within_park ? "Location inside the park"
          : `Location about ${(r.meters_outside ?? 0).toLocaleString("en-US")} m outside the park`}</p>
        {otherFlags.length > 0 && <p>Review · {otherFlags.map(f => FLAG_LABELS[f] ?? f).join(", ")}</p>}
        {r.flags.includes("possible_typo") && <p className="record-contact">
          <span>Possible typing mistake: {typoReason(r.people_with_dogs, r.dogs, r.same_time, r.related)}. The count could still be right.</span>
          {r.dogs === 0 && r.same_time && <button type="button" className="text-action" onClick={() => open("Report", r.same_time!.id)}>
            Open report #{r.related[r.same_time.id]}
          </button>}
        </p>}
        {r.checked_at && <p>Checked by {r.checked_by} · {parkTimestamp.format(new Date(r.checked_at))}</p>}
        {r.same_browser.total > 0 && <p className="record-contact">
          <span>Same browser profile as {plural(r.same_browser.total, "other report")}. Sharing a browser profile doesn’t prove the same person or device.</span>
          {r.same_browser.ids.map(id => <button type="button" className="text-action" key={id} onClick={() => open("Report", id)}>
            <span className="sr-only">report </span>#{r.related[id]}
          </button>)}
          {r.same_browser.total > r.same_browser.ids.length && <span>Showing the latest {r.same_browser.ids.length}.</span>}
        </p>}
        {matching.length > 0 && <p className="record-contact">
          <span>Same date, times and counts as</span>
          {matching.map(id => <button type="button" className="text-action" key={id} onClick={() => open("Report", id)}>
            <span className="sr-only">report </span>#{r.related[id]}
          </button>)}
        </p>}
      </details>
      {r.edits.length > 0 && <details>
        <summary>Edit history ({r.edits.length})<Icon name="down" size={17} /></summary>
        <EditHistory edits={r.edits} open={id => open("Feedback", id)} />
      </details>}
      {editing && <ReportEditor report={r} feedback={feedback} onClose={() => closeEditor()} onConflict={refresh}
        onSaved={() => { closeEditor("Changes saved"); refresh(); }} />}
      {changing && <StatusForm key={changing} id={r.id} displayId={r.label} revision={r.revision} change={changing} feedback={feedback} onClose={() => closeStatus()} onConflict={refresh}
        onSaved={message => { closeStatus(message); refresh(); }} />}
      <div className="record-actions" ref={actions}>
        {!editing && !changing && <button type="button" className="text-action" ref={editButton}
          aria-label={`Edit report #${r.label}`} onClick={() => { setSaved(""); setEditing(true); }}>
          Edit report
        </button>}
        <span role="status" className="edit-status">{saved}</span>
        {!editing && !changing && statusChanges.map(change => <button type="button" className="text-action" key={change}
          data-change={change} onClick={() => { setSaved(""); setChanging(change); }}>{statusLabel(change)}</button>)}
        <button type="button" className="text-action" aria-disabled={busy} aria-busy={busy} onClick={changeFlag}>
          <Icon name={flagged ? "flagFilled" : "flag"} size={17} />
          {flagged ? "Remove flag" : "Flag as possibly inaccurate"}
        </button>
        {!editing && !changing && (r.flags.length > 0 || matching.length > 0 || r.checked_at) &&
          <CheckReport report={r} refresh={refresh} />}
        <span role="status" className="quality-flag">{flagged ? "Flagged as possibly inaccurate" : ""}</span>
      </div>
      {problem && <p role="alert" className="error">{problem}</p>}
    </article>
  );
}

export function FeedbackCard({ message: m, refresh, open }: { message: Message; refresh: () => void; open: Open }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [erasing, setErasing] = useState(false);
  const [saved, setSaved] = useState("");
  const readButton = useRef<HTMLButtonElement>(null);
  const eraseButton = useRef<HTMLButtonElement>(null);
  const reportId = m.report_entry_id;

  function closeErase(message = "") {
    flushSync(() => { setErasing(false); setSaved(message); });
    // Erasing everything removes the button that started it.
    (message ? readButton : eraseButton).current?.focus();
  }

  async function change(action: string) {
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      const res = await sendAdmin("PATCH", { id: m.id, action });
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
      {m.message ? <p>{m.message}</p> : <p className="hint">Message erased</p>}
      {m.email && <p className="record-email">
        <a href={`mailto:${m.email}?subject=${encodeURIComponent("Your message about Bayfront Park Count")}`}>{m.email}</a>
      </p>}
      {m.erasures.length > 0 && <details>
        <summary>Edit history ({m.erasures.length})<Icon name="down" size={17} /></summary>
        <ErasureHistory erasures={m.erasures} />
      </details>}
      {erasing && <EraseFeedbackForm id={m.id} email={!!m.email} message={!!m.message} device={m.has_device_details}
        onClose={() => closeErase()} onConflict={refresh} onSaved={message => { closeErase(message); refresh(); }} />}
      <div className="record-actions">
        {reportId && <button className="text-action" onClick={() => open("Report", reportId, m.id)}>
          View report #{m.report_label} →
        </button>}
        <button className="text-action" ref={readButton} aria-disabled={busy} onClick={() => change(m.is_read ? "unread" : "read")}>
          {m.is_read ? "Mark unread" : "Mark read"}
        </button>
        <button className="text-action" aria-disabled={busy} onClick={() => change(m.resolved ? "reopen" : "resolve")}>
          {m.resolved ? "Reopen" : "Resolve"}
        </button>
        <button className="text-action" aria-disabled={busy} onClick={() => change(m.archived ? "unarchive" : "archive")}>
          {m.archived ? "Unarchive" : "Archive"}
        </button>
        {!erasing && (m.email || m.message || m.has_device_details) && <button type="button" className="text-action" ref={eraseButton}
          onClick={() => { setSaved(""); setErasing(true); }}>Erase details</button>}
        <span role="status" className="edit-status">{saved}</span>
      </div>
      {problem && <p role="alert" className="error">{problem}</p>}
    </article>
  );
}

const received = parkFormat({ month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Amber marks something to look at. Everything else stays quiet.
function Chips({ items, alerts = [] }: { items: (string | false | 0 | null)[]; alerts?: (string | false | 0 | null)[] }) {
  return <span className="chips">
    {alerts.map(item => item && <span key={item} data-alert>{item}</span>)}
    {items.map(item => item && <span key={item}>{item}</span>)}
  </span>;
}

const sortColumns = Object.keys(SORT_COLUMNS) as SortColumn[];
const currentSort = (request: Target) => parseSort(request.sort) ?? parseSort(null)!;

function SortHeadings({ request, load }: { request: Target; load: Load }) {
  const sort = currentSort(request);
  return <div className="record-cells sort-headings" role="group" aria-label="Sort reports">
    <span />
    {sortColumns.map(column => {
      const { label, by } = SORT_COLUMNS[column];
      const active = column === sort.column;
      const next = nextSort(sort, column);
      return <button type="button" key={column} data-sorted={active ? sort.direction : undefined} data-next={next.direction}
        aria-label={active ? `${label}, sorted ${sortOrder(sort)}` : undefined} title={`Sort by ${by}, ${sortOrder(next)}`}
        onClick={() => load({ ...request, page: undefined, opened: undefined, sort: sortValue(next) }, { keep: true, history: "replace" })}>
        {label}<Icon name="arrow" size={12} />
      </button>;
    })}
    <span className="sr-only" role="status">Sorted by {SORT_COLUMNS[sort.column].by}, {sortOrder(sort)}</span>
  </div>;
}

export function ReportRows({ label, rows, request, load, matching, open, refresh }: {
  label: string; rows: Report[]; request: Target; load: Load; matching?: Map<string, string[]>; open: Open; refresh: () => void;
}) {
  return <RecordList label={label} kind="reports" headings={<SortHeadings request={request} load={load} />}>
    {rows.map(r => {
      const same = matching?.get(r.id) ?? [];
      return <RecordRow key={r.id} id={r.id} displayId={r.label} name="Report" startOpen={request.opened === r.id} cells={<>
        <span>{fmtDate(r.visit_date, { weekday: "short", month: "short", day: "numeric" })}</span>
        <span>{fmtRange(r.start_time, r.end_time)}</span>
        <span>{r.people}<span className="sr-only"> people</span></span>
        <span>{r.people_with_dogs}<span className="sr-only"> with dogs</span></span>
        <span>{r.dogs}<span className="sr-only"> dogs</span></span>
        <span className="excerpt">{[r.name, r.notes].filter(Boolean).join(" · ")}</span>
        <span>{r.photos > 0 && <>{r.photos}<span className="sr-only"> photos</span></>}</span>
        <Chips alerts={[...r.flags.map(f => FLAG_LABELS[f] ?? f), same.length > 0 && `Same as ${same.map(id => "#" + r.related[id]).join(", ")}`,
          isHeld(r) && "Awaiting approval", r.quality_flagged && "Flagged"]}
          items={[r.within_park && "Inside park", r.is_test && "Test data", r.excluded && "Excluded",
            r.checked_at && "Checked", r.revision > 0 && "Edited"]} />
      </>}>
        <ReportCard report={r} matching={same} open={open} refresh={refresh} />
      </RecordRow>;
    })}
  </RecordList>;
}

function FeedbackRows({ rows, archived, request, open, refresh }: {
  rows: Message[]; archived: boolean; request: Target; open: Open; refresh: () => void;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [problem, setProblem] = useState("");
  // A message can leave the list after an update or a filter change.
  const chosen = rows.filter(m => picked.includes(m.id));
  const all = chosen.length === rows.length;

  async function change(action: string, done: string) {
    if (busy || !chosen.length) return;
    setBusy(true);
    setProblem("");
    try {
      const res = await sendAdmin("PATCH", { ids: chosen.map(m => m.id), action });
      if (!res.ok && res.status !== 401) throw Error();
      if (res.ok) setStatus(`${plural(chosen.length, "message")} ${done}`);
      setPicked([]);
      refresh();
    } catch {
      setProblem("Couldn’t update the messages. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const unread = chosen.some(m => !m.is_read), unresolved = chosen.some(m => !m.resolved);
  const button = (label: string, action: string, done: string) =>
    <button type="button" className="text-action" aria-disabled={busy} onClick={() => change(action, done)}>{label}</button>;

  return <>
    <div className="bulk-actions">
      {chosen.length > 0 ? <>
        <span>{chosen.length} selected</span>
        {unread ? button("Mark read", "read", "marked read") : button("Mark unread", "unread", "marked unread")}
        {unresolved ? button("Resolve", "resolve", "resolved") : button("Reopen", "reopen", "reopened")}
        {archived ? button("Unarchive", "unarchive", "unarchived") : button("Archive", "archive", "archived")}
      </> : <span>{status || "Select messages to update them together."}</span>}
      <span className="sr-only" role="status">{chosen.length ? `${chosen.length} selected` : status}</span>
      {problem && <p role="alert" className="error">{problem}</p>}
    </div>
    <RecordList label="Messages" kind="feedback"
      columns={["ID", "Received", "Category", "Message", "Reply to", "Report", "Status"]}
      select={<label className="pick"><input type="checkbox" aria-label="Select all messages on this page" checked={all}
        ref={box => { if (box) box.indeterminate = chosen.length > 0 && !all; }}
        onChange={() => { setStatus(""); setPicked(all ? [] : rows.map(m => m.id)); }} /></label>}>
      {rows.map(m => <RecordRow key={m.id} id={m.id} name="Feedback" startOpen={request.opened === m.id} unread={!m.is_read}
        select={<label className="pick"><input type="checkbox" aria-label={`Select feedback #${m.id}`} checked={picked.includes(m.id)}
          onChange={e => {
            setStatus("");
            setPicked(e.target.checked ? [...picked, m.id] : picked.filter(id => id !== m.id));
          }} /></label>}
        cells={<>
          <span>{received.format(new Date(m.created_at))}</span>
          <span>{m.category}</span>
          <span className="excerpt">{m.message || "Message erased"}</span>
          <span className="excerpt">{m.email}</span>
          <span>{m.report_label && "#" + m.report_label}</span>
          <Chips items={[!m.is_read && "Unread", m.resolved && "Resolved"]} />
        </>}>
        <FeedbackCard message={m} open={open} refresh={refresh} />
      </RecordRow>)}
    </RecordList>
  </>;
}

type Choice = [value: string, label: string];
const reportTypes: Choice[] = [["all", "All report types"], ["public", "Public reports"], ["test", "Test reports"]];
const reportFlags: Choice[] = [["all", "Any flag status"], ["flagged", "Flagged by organizers"],
  ["unflagged", "Not flagged by organizers"], ["excluded", "Excluded from public results"],
  ["held", "Large count awaiting approval"], ["automatic", "Any automatic flag"],
  ...Object.entries(FLAG_LABELS)];
const locations: Choice[] = [["all", "Any location"], ["inside", "Inside park"], ["outside", "Outside park"], ["none", "No location shared"]];
const attached: Choice[] = [["all", "Any details"], ["photos", "With photos"], ["notes", "With notes"],
  ["contact", "With contact details"], ["edited", "Edited"]];
const sorts = sortColumns.flatMap(column => (["desc", "asc"] as const).map((direction): Choice =>
  [sortValue({ column, direction }), `${SORT_COLUMNS[column].label}, ${sortOrder({ column, direction })}`]));
const statuses: Choice[] = [["all", "All messages"], ["unread", "Unread"], ["open", "Unresolved"],
  ["resolved", "Resolved"], ["archived", "Archived"]];
const categories: Choice[] = [["", "All categories"], ...INBOX_CATEGORIES.map(name => [name, name] as Choice)];

function Filters({ request, load, matches, total, today, totals }: {
  request: Target; load: Load; matches: number; total: number; today: string; totals: RecordsData["totals"];
}) {
  const reports = request.view === "reports";
  const [typed, setTyped] = useState({ search: request.search ?? "", from: request.from ?? "", to: request.to ?? "" });
  const daysAgo = (n: number) => addDays(today, -n);
  const week = `${daysAgo(6)}/${today}`;
  const ranges: Choice[] = [["", "Any date"], [`${today}/${today}`, "Today"], [`${daysAgo(1)}/${daysAgo(1)}`, "Yesterday"],
    [week, "Last 7 days"], [`${daysAgo(29)}/${today}`, "Last 30 days"]];
  const range = typed.from || typed.to ? `${typed.from}/${typed.to}` : "";
  // Safari shows today's date in an empty date field, which reads as a filter. Show the
  // fields only when someone asks for them, already filled in.
  const [custom, setCustom] = useState(!ranges.some(([value]) => value === range));
  const timer = useRef(0);
  const [exporting, setExporting] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => () => clearTimeout(timer.current), []);
  // A search waits for a pause in typing. Keep an order chosen meanwhile.
  const latest = useRef(request);
  useEffect(() => { latest.current = request; });

  function apply(changes: Partial<Target>, text = typed) {
    clearTimeout(timer.current);
    // A year being typed passes through dates such as 0002-12-25.
    const day = (value: string) => value > "2000" ? value : undefined;
    load({ ...latest.current, page: undefined, opened: undefined, search: text.search.trim() || undefined,
      from: day(text.from), to: day(text.to), ...changes }, { keep: true, history: "replace" });
  }
  function type(change: Partial<typeof typed>) {
    const next = { ...typed, ...change };
    setTyped(next);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => apply({}, next), 300);
  }
  const select = (key: "reportType" | "reportFlag" | "location" | "has" | "status" | "category", label: string, choices: Choice[]) =>
    <select aria-label={label} className="admin-select" value={request[key] ?? choices[0][0]}
      onChange={e => apply({ [key]: e.target.value })}>
      {choices.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select>;
  const active = (["search", "from", "to", "reportType", "reportFlag", "location", "has", "status", "category"] as const)
    .some(key => request[key] && request[key] !== "all");

  async function exportShown() {
    if (exporting) return;
    setExporting(true);
    setProblem("");
    try {
      const { params, headers } = adminRequest(request);
      params.set("filtered", "1");
      if (!reports) params.set("type", "feedback");
      const res = await fetch("/api/export?" + params, { headers, cache: "no-store" });
      if (!res.ok) throw Error();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await res.blob());
      link.download = `bayfront-${reports ? "entries" : "feedback"}-filtered.csv`;
      link.click();
      // Give the browser time to start the download.
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    } catch {
      setProblem("Couldn’t export these records. Please try again.");
    }
    setExporting(false);
  }

  return <form className="record-tools" role="search" onSubmit={e => { e.preventDefault(); apply({}); }}>
    <div className="filters">
      <label className="record-search">Search <input type="search" className="admin-input" maxLength={200} autoComplete="off"
        value={typed.search} placeholder={reports ? "Name, contact, notes or report ID" : "Message, email or feedback number"}
        onChange={e => type({ search: e.target.value })} /></label>
      {reports && <>
        <select aria-label="Visit date" className="admin-select" value={custom ? "custom" : range} onChange={e => {
          const own = e.target.value === "custom";
          const [from, to] = (own ? range || week : e.target.value || "/").split("/");
          setCustom(own);
          setTyped({ ...typed, from, to });
          apply({}, { ...typed, from, to });
        }}>
          {ranges.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          <option value="custom">Choose dates…</option>
        </select>
        {custom && <>
          <label className="date-filter">From <input type="date" className="admin-input" value={typed.from}
            onChange={e => type({ from: e.target.value })} /></label>
          <label className="date-filter">To <input type="date" className="admin-input" value={typed.to}
            onChange={e => type({ to: e.target.value })} /></label>
        </>}
      </>}
    </div>
    <div className="record-exports">
      {active && matches > 0 && <button type="button" className="text-action" aria-disabled={exporting} onClick={exportShown}>
        <Icon name="download" size={17} /> Export {matches} shown
      </button>}
      <a href={reports ? "/api/export" : "/api/export?type=feedback"} download
        aria-label={reports ? "Export all CSV reports" : "Export all CSV feedback"}>
        <Icon name="download" size={17} /> Export all CSV
      </a>
    </div>
    <div className="filters">
      {reports ? <>
        {select("reportType", "Report type", reportTypes)}
        {select("reportFlag", "Flags", reportFlags)}
        {select("location", "Location", locations)}
        {select("has", "Details", attached)}
        {/* Wide windows sort with the headings instead. */}
        <select aria-label="Sort reports" className="admin-select sort-choice" value={sortValue(currentSort(request))}
          onChange={e => apply({ sort: e.target.value })}>
          {sorts.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </> : <>
        {select("status", "Message status", statuses)}
        {select("category", "Message category", categories)}
      </>}
      <span role="status">{matches} of {total} {reports ? "reports" : "messages"}
        {reports && ` · ${totals.publicReports} public · ${totals.reports - totals.publicReports} excluded · ${totals.tests} test`}</span>
      {active && <button type="button" className="text-action" onClick={() => {
        clearTimeout(timer.current);
        setTyped({ search: "", from: "", to: "" });
        setCustom(false);
        load({ view: request.view, sort: request.sort }, { keep: true, history: "replace" });
      }}>Clear filters</button>}
    </div>
    {problem && <p role="alert" className="error">{problem}</p>}
  </form>;
}

export type RecordsData = { today: string; id: string | null; page: number; pages: number; matches: number;
  totals: Record<"publicReports" | "reports" | "feedback" | "archived" | "tests", number> } &
  ({ view: "reports"; rows: Report[] } | { view: "feedback"; rows: Message[] });

export function RecordsPanel({ data, load, request, open, refresh }: {
  data: RecordsData; load: Load; request: Target; open: Open; refresh: () => void;
}) {
  const { totals, page, pages } = data;
  const reports = data.view === "reports";
  const archived = request.status === "archived";
  const total = reports ? totals.reports + totals.tests : archived ? totals.archived : totals.feedback;
  const back = request.back ?? request.view;
  // Someone may look for a message in Reports, or the reverse.
  const other = parseRef(request.search ?? "");
  const reportSearch = /^report\b/i.test(request.search ?? "") && reportLabel(request.search ?? "");
  return <>
    {data.id ? <div className="record-tools">
      <button className="text-action" onClick={() => request.back ? window.history.back() : load({ view: back })}>
        ← Back to {views[back]}</button>
    </div> : <Filters request={request} load={load} matches={data.matches} total={total} totals={totals} today={data.today} />}
    {data.rows.length === 0 ? (
      <div className="card record-empty">
        <Icon name={reports ? "log" : "message"} size={28} />
        <h2>{data.id ? `${reports ? "Report" : "Message"} unavailable`
          : reports ? total ? "No matching reports" : "No reports yet" : "No messages here"}</h2>
        <p className="hint">{data.id ? `${reports ? "Report" : "Feedback"} #${data.id} could not be found.`
          : reports ? total ? "Try changing the search, dates or filters." : "Visits will appear here when someone saves a count."
          : archived && !total ? "Archived messages appear here."
          : total ? "Try another search, status or category."
          : totals.archived ? "Choose Archived to see older messages." : "New messages will appear here."}</p>
        {!reports && reportSearch && <button type="button" className="text-action"
          onClick={() => load({ view: "reports", search: "Report #" + reportSearch })}>Open Report #{reportSearch} →</button>}
        {other?.kind === "Feedback" && reports && <button type="button" className="text-action"
          onClick={() => open(other.kind, other.id)}>Open {other.kind} #{other.id} →</button>}
      </div>
    ) : data.id ? data.view === "reports"
      ? <ReportCard key={data.id} report={data.rows[0]} feedback={request.feedback} open={open} refresh={refresh} />
      : <FeedbackCard key={data.id} message={data.rows[0]} open={open} refresh={refresh} />
      : data.view === "reports" ? <ReportRows label="Reports" rows={data.rows} request={request} load={load} open={open} refresh={refresh} />
      : <FeedbackRows rows={data.rows} archived={archived} request={request} open={open} refresh={refresh} />}
    <Pages page={page} pages={pages} change={n => load({ ...request, opened: undefined, page: n })} />
  </>;
}
