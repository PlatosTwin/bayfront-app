import "server-only";
import { ENTRY_IS_FINAL, type Query } from "./db";
import { countError, LIMITS, reviewFlags, TEST_VISIT_MARKER, visitCheck } from "./park";
import { parseRef } from "./record-ref";
import { EDIT_FIELDS, type EditField } from "./report-fields";

type Values = Record<EditField, string | number | null>;
type Result = { status: number; error?: string };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TEXT_LIMITS = { notes: LIMITS.notes, name: 120, email: 200, phone: 40 };

const bad = (error: string, status = 400) => ({ status, error });

// Saves a correction and its audit record in one statement. Nothing edits or
// deletes audit records. They leave only with their report.
export async function editReport(q: Query, body: Record<string, unknown>): Promise<Result> {
  const { id, revision } = body;
  if (typeof id !== "string" || !/^[1-9]\d{0,17}$/.test(id) || !Number.isInteger(revision))
    return bad("Invalid report edit.");
  const editor = typeof body.editor === "string" ? body.editor.trim() : "";
  const reason = typeof body.reason === "string" ? body.reason.trim() : "";
  if (!editor || editor.length > 120 || editor.includes("\0")) return bad("Enter your name.");
  if (!reason || reason.length > 500 || reason.includes("\0")) return bad("Enter a reason for this change.");

  const cited = typeof body.feedback === "string" ? body.feedback.trim() : "";
  const source = cited ? parseRef(cited, "Feedback") : null;
  if (cited && source?.kind !== "Feedback") return bad("Enter a feedback ID, such as Feedback #17.");

  const input = (body.fields ?? {}) as Record<string, unknown>;
  const next = {} as Values;
  for (const key of ["visit_date", "start_time", "end_time"] as const) {
    const value = input[key];
    if (typeof value !== "string" || !(key === "visit_date" ? DATE : TIME).test(value))
      return bad("Enter a date, start time and end time.");
    next[key] = value;
  }
  const date = String(next.visit_date);
  if (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)
    return bad("Enter a valid date.");
  for (const key of ["people", "people_with_dogs", "dogs"] as const) {
    const value = input[key];
    next[key] = typeof value === "number" ? value : NaN;
  }
  for (const key of ["notes", "name", "email", "phone"] as const) {
    const value = input[key];
    if (typeof value !== "string" || value.includes("\0")) return bad("Check the notes and contact details.");
    const text = value.replace(/\r\n?/g, "\n").trim();
    if (text.length > TEXT_LIMITS[key]) return bad(`Keep ${key} within ${TEXT_LIMITS[key]} characters.`);
    next[key] = text || null;
  }

  const [row] = await q(`select revision, visit_date::text as visit_date, start_time, end_time, people,
    people_with_dogs, dogs, notes, name, email, phone, distance_m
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
    const check = visitCheck(date, String(next.start_time), String(next.end_time), new Date(), false);
    if (check.error) return bad(check.error);
  }
  if (touched("people", "people_with_dogs", "dogs")) {
    const error = countError(Number(next.people), Number(next.people_with_dogs), Number(next.dogs));
    if (error) return bad(error);
  }
  if (touched("email") && next.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(next.email)))
    return bad("That email address doesn't look right.");
  // The marker controls what the public can see. An edit must not publish or hide a visit.
  const isTest = (notes: Values["notes"]) => String(notes ?? "").includes(TEST_VISIT_MARKER);
  if (isTest(before.notes) !== isTest(next.notes))
    return bad(`Editing can't add or remove the ${TEST_VISIT_MARKER} test marker.`);

  if (source && !(await q("select 1 from feedback where id = $1", [source.id])).length)
    return bad(`Feedback #${source.id} doesn't exist.`);

  const flags = reviewFlags({
    start: String(next.start_time), end: String(next.end_time), people: Number(next.people),
    dogs: Number(next.dogs), distance: row.distance_m as number | null,
  });
  const changes = Object.fromEntries(changed.map(key => [key, [before[key], next[key]]]));
  const [saved] = await q(`with saved as (
      update entries set visit_date = $3, start_time = $4, end_time = $5, people = $6,
        people_with_dogs = $7, dogs = $8, notes = $9, name = $10, email = $11, phone = $12,
        flags = $13, revision = revision + 1
      where id = $1 and revision = $2 returning id
    )
    insert into entry_edits (entry_id, editor, reason, changes, feedback_id)
    select id, $14, $15, $16::text::jsonb, $17::bigint from saved returning entry_id`,
  [id, revision, ...EDIT_FIELDS.map(key => next[key]), flags, editor, reason, JSON.stringify(changes), source?.id ?? null]);
  return saved ? { status: 200 } : stale;
}
