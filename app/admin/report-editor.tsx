"use client";

import { useEffect, useRef, useState } from "react";
import { LIMITS } from "@/lib/park";
import { EDIT_FIELDS, FIELD_LABELS, type EditField, type FeedbackErasure, type ReportEdit } from "@/lib/report-fields";
import { fullDate, plural } from "@/lib/format";
import { fmtTime } from "@/lib/visit-time";
import TimePicker from "../time-picker";
import { parkTimestamp } from "./charts";
import { sendAdmin } from "./send";

export type Editable = Record<EditField, string | number | null> & { id: string; label: string; revision: number };

const EDITOR_KEY = "organizer-editor-name";

export function savedName() {
  try { return localStorage.getItem(EDITOR_KEY) ?? ""; } catch { return ""; }
}

export function saveName(name: string) {
  try { localStorage.setItem(EDITOR_KEY, name.trim()); } catch { /* Storage disabled. */ }
}

function ChangeNote({ feedback, cite = true }: { feedback?: string; cite?: boolean }) {
  return (
    <div className="editor-row">
      <label className="field">Your name
        <input name="editor" required maxLength={LIMITS.name} autoComplete="name" defaultValue={savedName()} />
      </label>
      <label className="field">Reason for change
        <input name="reason" required maxLength={500} autoComplete="off" />
      </label>
      {cite && <label className="field">Feedback ID (optional)
        <input name="feedback" maxLength={40} autoComplete="off" placeholder="Feedback #17"
          defaultValue={feedback ? `Feedback #${feedback}` : ""} />
      </label>}
    </div>
  );
}

// Read the form itself, so typing doesn't re-render the list around it.
function edited(form: Element) {
  return [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([name=editor]), textarea")]
    .some(field => field instanceof HTMLInputElement && field.type === "checkbox"
      ? field.checked !== field.defaultChecked : field.value !== (field.dataset.saved ?? field.defaultValue));
}

// The picker is a button, so a hidden field carries its time. A hidden field's defaultValue
// changes with its value, so keep the saved time beside it.
function TimeField({ name, saved }: { name: "start_time" | "end_time"; saved: string }) {
  const [value, setValue] = useState(saved);
  return (
    <div className="field time-edit">
      <span aria-hidden="true">{FIELD_LABELS[name]}</span>
      <TimePicker name={name === "start_time" ? "start" : "end"} label={FIELD_LABELS[name]} value={value} onChange={setValue} />
      <input type="hidden" name={name} value={value} data-saved={saved} />
    </div>
  );
}

export const hasUnsavedEdits = () => !!document.querySelector('[data-photo-unsaved="true"]') ||
  [...document.querySelectorAll(".report-editor")].some(edited);
export const confirmLeaving = () => !hasUnsavedEdits() || window.confirm("Leave without saving your changes?");

export function ReportEditor({ report, feedback, onClose, onSaved, onConflict }: {
  report: Editable; feedback?: string; onClose: () => void; onSaved: () => void; onConflict: () => void;
}) {
  // Keep the revision the form started from, even if the card refreshes behind it.
  const [initial] = useState(report);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    // Not the date, the first field. An iPhone opens its calendar as soon as the date has focus.
    form.current!.focus({ preventScroll: true });
    form.current!.scrollIntoView({ block: "nearest" });
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? "");
    const fields = Object.fromEntries(EDIT_FIELDS.map(key => [key,
      typeof initial[key] === "number" ? Number(text(key)) : text(key)]));
    setBusy(true);
    setProblem("");
    try {
      const res = await sendAdmin("PATCH", {
        action: "edit_report", id: initial.id, revision: initial.revision, fields,
        editor: text("editor"), reason: text("reason"), feedback: text("feedback"),
      });
      if (res.ok) {
        saveName(text("editor"));
        return onSaved();
      }
      if (res.status === 401) setProblem("Sign in again to edit this report.");
      else setProblem((await res.json()).error ?? "Couldn’t save the changes. Please try again.");
      if (res.status === 409) onConflict();
    } catch {
      setProblem("Couldn’t save the changes. Please try again.");
    }
    setBusy(false);
  }

  const input = (key: EditField, props: React.InputHTMLAttributes<HTMLInputElement>) =>
    <label className="field">{FIELD_LABELS[key]}
      <input name={key} defaultValue={initial[key] ?? ""} {...props} />
    </label>;
  const count = { type: "number", inputMode: "numeric", min: 0, max: LIMITS.maxCount, required: true } as const;

  return (
    <form className="report-editor" ref={form} tabIndex={-1} aria-label={`Edit report #${initial.label}`} onSubmit={submit}
      onKeyDown={e => { if (e.key === "Escape" && !e.defaultPrevented && !busy &&
        (!edited(e.currentTarget) || window.confirm("Discard your changes to this report?"))) onClose(); }}>
      <div className="editor-row">
        {input("visit_date", { type: "date", required: true })}
        <TimeField name="start_time" saved={String(initial.start_time)} />
        <TimeField name="end_time" saved={String(initial.end_time)} />
      </div>
      <div className="editor-row">
        {input("people", count)}
        {input("people_with_dogs", count)}
        {input("dogs", count)}
      </div>
      <label className="field">{FIELD_LABELS.notes}
        <textarea name="notes" rows={3} maxLength={LIMITS.notes} defaultValue={initial.notes ?? ""} />
      </label>
      <div className="editor-row">
        {input("name", { maxLength: LIMITS.name, autoComplete: "off" })}
        {input("email", { type: "email", maxLength: LIMITS.email, autoComplete: "off" })}
        {input("phone", { type: "tel", maxLength: LIMITS.phone, autoComplete: "off" })}
      </div>
      <ChangeNote feedback={feedback} />
      {problem && <p role="alert" className="error">{problem}</p>}
      <div className="editor-actions">
        <button className="btn primary" aria-disabled={busy} aria-busy={busy}>{busy ? "Saving…" : "Save changes"}</button>
        <button type="button" className="text-action" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

function shown(key: EditField, value: string | number | null) {
  if (value === null || value === "") return "empty";
  if (key === "visit_date") return fullDate(String(value));
  if (key === "start_time" || key === "end_time") return fmtTime(String(value));
  return String(value);
}

export type StatusChange = "exclude" | "restore" | "approve_count" | "hide_photos" | "erase_contact";
const statusForms: Record<StatusChange, { label: string; effect: string; done: string }> = {
  exclude: { label: "Exclude from public results", done: "Excluded from public results",
    effect: "This removes the report and any photos from Past Days, Coverage, the highest counts and public downloads. You can restore the report later." },
  restore: { label: "Restore to public results", done: "Restored to public results",
    effect: "Everyone will see this report and any public photos again." },
  approve_count: { label: "Approve large count", done: "Count approved",
    effect: "The day’s highest counts will include this report." },
  hide_photos: { label: "Make photos private", done: "Photos are private",
    effect: "This removes all of this report’s photos from Past Days. Organizers can still see the photos. You can’t make the photos public again." },
  erase_contact: { label: "Erase contact details", done: "Contact details erased",
    effect: "This permanently removes the name, email, phone, location, scrambled IP address, browser ID and browser details from the report. The report is disconnected from the visitor’s site activity, and that activity loses its exact times, city, browser and device model. Old names, contact details and notes are also removed from Edit history. The counts, photos, photo dates and current notes stay. Don’t put personal details in the reason." },
};
export const statusLabel = (change: StatusChange) => statusForms[change].label;

type ChangeForm = { onClose: () => void; onSaved: (message: string) => void; onConflict: () => void };

// Says what a change does and asks who is making it and why.
function ConfirmForm({ id, displayId = id, record, label, effect, note, choices, save, done, onClose, onSaved, onConflict }: ChangeForm & {
  id: string; displayId?: string; record: "report" | "message"; label: string; effect: string; note: React.ReactNode; choices?: React.ReactNode;
  save: (data: FormData) => object; done: string;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const failed = `Couldn’t update this ${record}. Please try again.`;
  useEffect(() => {
    // Start at the first choice. Without one, start at the first empty field, as the name is usually filled in.
    const fields = [...form.current!.querySelectorAll("input")];
    (fields.find(field => field.type === "checkbox" || !field.value) ?? fields[0]).focus();
    form.current!.scrollIntoView({ block: "nearest" });
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const text = (key: string) => String(data.get(key) ?? "");
    setBusy(true);
    setProblem("");
    try {
      const res = await sendAdmin("PATCH", { ...save(data), id,
        editor: text("editor"), reason: text("reason"), feedback: text("feedback") });
      if (res.ok) {
        saveName(text("editor"));
        return onSaved(done);
      }
      if (res.status === 401) setProblem(`Sign in again to update this ${record}.`);
      else setProblem((await res.json()).error ?? failed);
      if (res.status === 409) onConflict();
    } catch {
      setProblem(failed);
    }
    setBusy(false);
  }

  return (
    <form className="report-editor" ref={form} aria-label={`${label}, ${record === "report" ? "report" : "feedback"} #${displayId}`}
      aria-describedby={`change-effect-${record}-${id}`} onSubmit={submit}
      onKeyDown={e => { if (e.key === "Escape" && !e.defaultPrevented && !busy &&
        (!edited(e.currentTarget) || window.confirm("Discard what you typed?"))) onClose(); }}>
      <p id={`change-effect-${record}-${id}`}>{effect}</p>
      {choices}
      {note}
      {problem && <p role="alert" className="error">{problem}</p>}
      <div className="editor-actions">
        <button className="btn primary" aria-disabled={busy} aria-busy={busy}>{busy ? "Saving…" : label}</button>
        <button type="button" className="text-action" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

export function StatusForm({ id, revision, change, feedback, ...form }: ChangeForm & {
  id: string; displayId: string; revision: number; change: StatusChange; feedback?: string;
}) {
  return <ConfirmForm {...form} {...statusForms[change]} id={id} record="report" note={<ChangeNote feedback={feedback} />}
    save={() => ({ action: "change_report_status", revision, change })} />;
}

// Starts with the email address ticked, as erasing a report's contact details also keeps its notes.
export function EraseFeedbackForm({ id, email, message, device, ...form }: ChangeForm & {
  id: string; email: boolean; message: boolean; device: boolean;
}) {
  return <ConfirmForm {...form} id={id} record="message" label="Erase details" done="Details erased"
    effect={`This permanently removes ${email || message ? `each item you tick${device ? ", plus " : ""}` : ""}${device ? "the scrambled IP address and the link to the sender’s site activity, along with the exact times, city, browser and device model of that activity" : ""}. The date, category and status stay. Don’t put personal details in the reason.`}
    choices={<>
      {(email || message) && <fieldset className="erase-choices">
        <legend className="sr-only">What to erase</legend>
        {email && <label><input type="checkbox" name="email" defaultChecked /> Email address</label>}
        {message && <label><input type="checkbox" name="message" defaultChecked={!email && !device} /> Message</label>}
      </fieldset>}
      {message && <p>Erasing the message here doesn’t erase the email alert that an organizer may have received. Delete the email from the inbox too.</p>}
    </>}
    note={<ChangeNote cite={false} />}
    save={data => ({ action: "erase_feedback", email: data.has("email"), message: data.has("message") })} />;
}

const ERASED_LABELS = { email: "Email address erased", message: "Message erased", device: "Device details erased" };

export function ErasureHistory({ erasures }: { erasures: FeedbackErasure[] }) {
  return (
    <ol className="edit-history">
      {[...erasures].reverse().map((entry, i) => <li key={erasures.length - i}>
        <p><b>{entry.editor}</b> · {parkTimestamp.format(new Date(entry.at))}</p>
        <p>Reason: {entry.reason}</p>
        <ul>{entry.erased.map(key => <li key={key}>{ERASED_LABELS[key]}</li>)}</ul>
      </li>)}
    </ol>
  );
}

export function EditHistory({ edits, open }: { edits: ReportEdit[]; open: (feedback: string) => void }) {
  return (
    <ol className="edit-history">
      {edits.map((edit, i) => <li key={edits.length - i}>
        <p><b>{edit.editor}</b> · {parkTimestamp.format(new Date(edit.at))}</p>
        <p>Reason: {edit.reason}</p>
        {edit.feedback && <button type="button" className="text-action" onClick={() => open(edit.feedback!)}>
          View Feedback #{edit.feedback} →
        </button>}
        <ul>
          {edit.changes.excluded && <li>{edit.changes.excluded[1] ? "Excluded from public results" : "Restored to public results"}</li>}
          {edit.changes.count_approved && <li>Large count approved</li>}
          {edit.changes.public_photos && <li>{plural(edit.changes.public_photos[0], "public photo")} made private</li>}
          {edit.changes.contact_erased && <li>Contact details erased</li>}
          {edit.changes.erased && <li>Old contact details or notes erased</li>}
          {EDIT_FIELDS.map(key => {
            const change = edit.changes[key];
            return change && <li key={key}>
              {FIELD_LABELS[key]}: {shown(key, change[0])} → {shown(key, change[1])}
            </li>;
          })}
        </ul>
      </li>)}
    </ol>
  );
}
