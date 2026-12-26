"use client";

import { useEffect, useRef, useState } from "react";
import { LIMITS } from "@/lib/park";
import { EDIT_FIELDS, FIELD_LABELS, type EditField, type ReportEdit } from "@/lib/report-fields";
import { fullDate, plural } from "@/lib/format";
import { fmtTime } from "@/lib/visit-time";
import { parkTimestamp } from "./charts";
import { sendAdmin } from "./send";

export type Editable = Record<EditField, string | number | null> & { id: string; revision: number };

const EDITOR_KEY = "organizer-editor-name";

export function savedName() {
  try { return localStorage.getItem(EDITOR_KEY) ?? ""; } catch { return ""; }
}

export function saveName(name: string) {
  try { localStorage.setItem(EDITOR_KEY, name.trim()); } catch { /* Storage disabled. */ }
}

function ChangeNote({ feedback }: { feedback?: string }) {
  return (
    <div className="editor-row">
      <label className="field">Your name
        <input name="editor" required maxLength={LIMITS.name} autoComplete="name" defaultValue={savedName()} />
      </label>
      <label className="field">Reason for change
        <input name="reason" required maxLength={500} autoComplete="off" />
      </label>
      <label className="field">Feedback ID (optional)
        <input name="feedback" maxLength={40} autoComplete="off" placeholder="Feedback #17"
          defaultValue={feedback ? `Feedback #${feedback}` : ""} />
      </label>
    </div>
  );
}

// Read the form itself, so typing doesn't re-render the list around it.
function edited(form: Element) {
  return [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([name=editor]), textarea")]
    .some(field => field.value !== field.defaultValue);
}

export const hasUnsavedEdits = () => [...document.querySelectorAll(".report-editor")].some(edited);
export const confirmLeaving = () => !hasUnsavedEdits() || window.confirm("Leave without saving your changes to this report?");

export function ReportEditor({ report, feedback, onClose, onSaved, onConflict }: {
  report: Editable; feedback?: string; onClose: () => void; onSaved: () => void; onConflict: () => void;
}) {
  // Keep the revision the form started from, even if the card refreshes behind it.
  const [initial] = useState(report);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
    first.current?.form?.scrollIntoView({ block: "nearest" });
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
    <form className="report-editor" aria-label={`Edit report #${initial.id}`} onSubmit={submit}
      onKeyDown={e => { if (e.key === "Escape" && !e.defaultPrevented && !busy &&
        (!edited(e.currentTarget) || window.confirm("Discard your changes to this report?"))) onClose(); }}>
      <div className="editor-row">
        {input("visit_date", { type: "date", required: true, ref: first } as React.InputHTMLAttributes<HTMLInputElement>)}
        {input("start_time", { type: "time", required: true })}
        {input("end_time", { type: "time", required: true })}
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
    effect: "This report and its photos will leave Past Days, coverage, the highest counts and public downloads. You can restore it later." },
  restore: { label: "Restore to public results", done: "Restored to public results",
    effect: "This report and its public photos will appear in public results again." },
  approve_count: { label: "Approve large count", done: "Count approved",
    effect: "This count will be included in the day’s highest counts." },
  hide_photos: { label: "Make photos private", done: "Photos are private",
    effect: "All photos on this report will leave Past Days. Organizers can still see them. You can’t make them public again." },
  erase_contact: { label: "Erase contact details", done: "Contact details erased",
    effect: "This permanently removes the name, email, phone, location, browser ID and linked device details. It also removes old names, contact details and notes from Edit history. The counts, photos and current notes stay. Don’t repeat personal details in the reason." },
};
export const statusLabel = (change: StatusChange) => statusForms[change].label;

export function StatusForm({ id, revision, change, feedback, onClose, onSaved, onConflict }: {
  id: string; revision: number; change: StatusChange; feedback?: string; onClose: () => void; onSaved: (message: string) => void; onConflict: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const { label, effect, done } = statusForms[change];
  useEffect(() => {
    // The name is usually filled in already. Start at the first empty field.
    const fields = [...form.current!.querySelectorAll("input")];
    (fields.find(field => !field.value) ?? fields[0]).focus();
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
      const res = await sendAdmin("PATCH", { action: "change_report_status", id, revision, change,
        editor: text("editor"), reason: text("reason"), feedback: text("feedback") });
      if (res.ok) {
        saveName(text("editor"));
        return onSaved(done);
      }
      if (res.status === 401) setProblem("Sign in again to update this report.");
      else setProblem((await res.json()).error ?? "Couldn’t update this report. Please try again.");
      if (res.status === 409) onConflict();
    } catch {
      setProblem("Couldn’t update this report. Please try again.");
    }
    setBusy(false);
  }

  return (
    <form className="report-editor" ref={form} aria-label={`${label}, report #${id}`} aria-describedby={`status-effect-${id}`} onSubmit={submit}
      onKeyDown={e => { if (e.key === "Escape" && !e.defaultPrevented && !busy &&
        (!edited(e.currentTarget) || window.confirm("Discard what you typed?"))) onClose(); }}>
      <p id={`status-effect-${id}`}>{effect}</p>
      <ChangeNote feedback={feedback} />
      {problem && <p role="alert" className="error">{problem}</p>}
      <div className="editor-actions">
        <button className="btn primary" aria-disabled={busy} aria-busy={busy}>{busy ? "Saving…" : label}</button>
        <button type="button" className="text-action" onClick={onClose}>Cancel</button>
      </div>
    </form>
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
