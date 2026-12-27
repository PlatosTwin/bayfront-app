import "server-only";
import { ENTRY_IS_FINAL, type Query } from "./db";
import { countError, LIMITS, reviewFlags, TEST_VISIT_MARKER, VISIT_STEP_MINUTES, visitCheck } from "./park";
import { parseRef } from "./record-ref";
import { EDIT_FIELDS, type EditField } from "./report-fields";
import { toStep } from "./visit-time";
import { isDate, isEmail, isRecordId, isTime } from "./validate";

type Values = Record<EditField, string | number | null>;
export type Result = { status: number; error?: string };

// Checking a report clears it from the review queue. The revision makes sure the
// organizer saw the current values.
export async function checkReport(q: Query, body: Record<string, unknown>): Promise<Result> {
  const { id, revision, checked } = body;
  if (!isRecordId(id) || !Number.isInteger(revision) || typeof checked !== "boolean")
    return bad("Invalid report check.");
  const editor = typeof body.editor === "string" ? body.editor.trim() : "";
  if (checked && (!editor || editor.length > LIMITS.name || editor.includes("\0"))) return bad("Enter your name.");
  const [row] = await q(`select revision from entries where id = $1 and ${ENTRY_IS_FINAL}`, [id]);
  if (!row) return bad("Report not found.", 404);
  const [saved] = await q(`update entries set checked_by = $3, checked_at = case when $4::boolean then now() end
    where id = $1 and revision = $2 returning id`, [id, revision, checked ? editor : null, checked]);
  return saved ? { status: 200 } : bad("Someone else changed this report. Look at the new values, then try again.", 409);
}

export const bad = (error: string, status = 400) => ({ status, error });

// Who made a change, why, and the message that asked for it, if any.
export async function editNote(q: Query, body: Record<string, unknown>) {
  const editor = typeof body.editor === "string" ? body.editor.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!editor || editor.length > LIMITS.name || editor.includes("\0")) return bad("Enter your name.");
  if (!reason || reason.length > 500 || reason.includes("\0")) return bad("Enter a reason for this change.");
  const cited = typeof body.feedback === "string" ? body.feedback.trim() : "";
  const source = cited ? parseRef(cited, "Feedback") : null;
  if (cited && source?.kind !== "Feedback") return bad("Enter a feedback ID, such as Feedback #17.");
  if (source && !(await q("select 1 from feedback where id = $1", [source.id])).length)
    return bad(`Feedback #${source.id} doesn't exist.`);
  return { editor, reason, feedback: source?.id ?? null };
}

// Saves a correction and its audit record in one statement. Nothing edits or
// deletes audit records. They leave only with their report.
export async function editReport(q: Query, body: Record<string, unknown>): Promise<Result> {
  const { id, revision } = body;
  if (!isRecordId(id) || !Number.isInteger(revision))
    return bad("Invalid report edit.");
  const note = await editNote(q, body);
  if ("error" in note) return note;

  const input = (body.fields ?? {}) as Record<string, unknown>;
  const { visit_date: date, start_time: start, end_time: end } = input;
  if (!date || !isTime(start) || !isTime(end)) return bad("Enter a date, start time and end time.");
  if (!isDate(date)) return bad("Enter a valid date.");
  const next = { visit_date: date, start_time: start, end_time: end } as Values;
  for (const key of ["people", "people_with_dogs", "dogs"] as const) {
    const value = input[key];
    next[key] = typeof value === "number" ? value : NaN;
  }
  for (const key of ["notes", "name", "email", "phone"] as const) {
    const value = input[key];
    if (typeof value !== "string" || value.includes("\0")) return bad("Check the notes and contact details.");
    const text = value.replace(/\r\n?/g, "\n").trim();
    if (text.length > LIMITS[key]) return bad(`Keep ${key} within ${LIMITS[key]} characters.`);
    next[key] = text || null;
  }

  const [row] = await q(`select revision, visit_date::text as visit_date, start_time, end_time, people,
    people_with_dogs, dogs, notes, name, email, phone
    from entries where id = $1 and ${ENTRY_IS_FINAL}`, [id]);
  if (!row) return bad("Report not found.", 404);
  const stale = bad("Someone else changed this report. Cancel, then edit it again.", 409);
  if (row.revision !== revision) return stale;

  const before = row as Values;
  if (typeof before.notes === "string") before.notes = before.notes.replace(/\r\n?/g, "\n");
  const changed = EDIT_FIELDS.filter(key => before[key] !== next[key]);
  if (!changed.length) return bad("Change at least one field before saving.");
  const touched = (...keys: EditField[]) => keys.some(key => changed.includes(key));

  // Check only what changed, so an older report can still have other fields corrected.
  if (touched("visit_date", "start_time", "end_time")) {
    const check = visitCheck(date, start, end, new Date(), false);
    if (check.error) return bad(check.error);
    if ((["start_time", "end_time"] as const).some(key => touched(key) && toStep(String(next[key]), VISIT_STEP_MINUTES) !== next[key]))
      return bad(`Choose times in ${VISIT_STEP_MINUTES}-minute steps, such as 2:05 or 2:10.`);
  }
  if (touched("people", "people_with_dogs", "dogs")) {
    const error = countError(Number(next.people), Number(next.people_with_dogs), Number(next.dogs));
    if (error) return bad(error);
  }
  if (touched("email") && next.email && !isEmail(next.email))
    return bad("That email address doesn't look right.");
  // The marker controls what the public can see. An edit must not publish or hide a visit.
  const isTest = (notes: Values["notes"]) => String(notes ?? "").includes(TEST_VISIT_MARKER);
  if (isTest(before.notes) !== isTest(next.notes))
    return bad(`Editing can't add or remove the ${TEST_VISIT_MARKER} test marker.`);

  const flags = reviewFlags({
    start, end, people: Number(next.people),
    dogs: Number(next.dogs),
  });
  const changes = Object.fromEntries(changed.map(key => [key, [before[key], next[key]]]));
  const [saved] = await q(`with saved as (
      update entries set visit_date = $3, start_time = $4, end_time = $5, people = $6,
        people_with_dogs = $7, dogs = $8, notes = $9, name = $10, email = $11, phone = $12,
        flags = $13, count_approved = count_approved or $18, revision = revision + 1, checked_by = null, checked_at = null
      where id = $1 and revision = $2 returning id
    )
    insert into entry_edits (entry_id, editor, reason, changes, feedback_id)
    select id, $14, $15, $16::text::jsonb, $17::bigint from saved returning entry_id`,
  [id, revision, ...EDIT_FIELDS.map(key => next[key]), flags, note.editor, note.reason, JSON.stringify(changes),
    // An organizer who enters a count has reviewed it.
    note.feedback, touched("people", "people_with_dogs", "dogs")]);
  return saved ? { status: 200 } : stale;
}
