import "server-only";
import { COUNT_IS_HELD, ENTRY_IS_FINAL, PHOTOS_FIXED, type Query } from "./db";
import { bad, editNote, type Result } from "./report-edit";
import { unlinkVisit } from "./traffic";
import { isRecordId } from "./validate";

// Each change updates the report and its audit record in one statement. It returns
// the report's ID only if something changed, so repeating a request adds no history.
const record = `insert into entry_edits (entry_id, editor, reason, feedback_id, changes) select id, $2, $3, $4::bigint,`;
const setExcluded = (excluded: boolean) => `with saved as (
    update entries set excluded = ${excluded} where id = $1 and ${ENTRY_IS_FINAL} and excluded <> ${excluded} returning id
  ) ${record} '{"excluded": [${!excluded}, ${excluded}]}'::jsonb from saved`;

const CHANGES: Record<string, string> = {
  exclude: setExcluded(true),
  restore: setExcluded(false),
  approve_count: `with saved as (
      update entries set count_approved = true where id = $1 and ${ENTRY_IS_FINAL} and ${COUNT_IS_HELD} returning id
    ) ${record} '{"count_approved": [false, true]}'::jsonb from saved`,
  // Removing the public ID ends every public link. The full photo stays for organizers.
  hide_photos: `with hidden as (
      update entry_photos set public_id = null, thumbnail = null
      where entry_id = $1 and public_id is not null and exists (select 1 from entries where id = $1 and ${ENTRY_IS_FINAL})
      returning entry_id
    ), saved as (select entry_id as id, count(*)::int as photos from hidden group by entry_id)
    ${record} jsonb_build_object('public_photos', jsonb_build_array(photos, 0)) from saved`,
  // Clears what could identify the visitor, here, in earlier edits and in the activity behind it. Every
  // part of the statement reads the report as it was, so the link is still there to follow. A new revision stops
  // an open editor from saving the old details again.
  erase_contact: `with saved as (
      update entries set name = null, email = null, phone = null, lat = null, lng = null, accuracy_m = null,
        distance_m = null, ip_hash = null, user_agent = null, site_visit_id = null, browser_id = null, revision = revision + 1
      where id = $1 and ${ENTRY_IS_FINAL} and revision = $5 returning id
    ), history as (
      update entry_edits set changes = changes - array['name', 'email', 'phone', 'notes'] || '{"erased": true}'::jsonb
      where entry_id in (select id from saved) and changes ?| array['name', 'email', 'phone', 'notes']
    ), ${unlinkVisit("select site_visit_id from entries where id in (select id from saved)")} ${record} '{"contact_erased": true}'::jsonb from saved returning entry_id`,
};

export async function changeReportStatus(q: Query, body: Record<string, unknown>): Promise<Result> {
  const { id, change } = body;
  if (!isRecordId(id) || typeof change !== "string" || !Object.hasOwn(CHANGES, change))
    return bad("Invalid report change.");
  if (change === "erase_contact" && !Number.isInteger(body.revision)) return bad("Invalid report change.");
  const note = await editNote(q, body);
  if ("error" in note) return note;
  if (!(await q(`select 1 from entries where id = $1 and ${ENTRY_IS_FINAL}`, [id])).length)
    return bad("Report not found.", 404);
  // A save sent again could still be adding photos. Stop that first, so the change sees them all.
  if (change === "hide_photos")
    await q(`update entries set photo_attempt = ${PHOTOS_FIXED} where id = $1 and ${ENTRY_IS_FINAL}`, [id]);
  const values = [id, note.editor, note.reason, note.feedback];
  if (change !== "erase_contact") await q(CHANGES[change], values);
  // An edit saved a moment ago may have added details the organizer hasn't seen.
  else if (!(await q(CHANGES[change], [...values, body.revision])).length)
    return bad("Someone else changed this report. Look at the new values, then try again.", 409);
  return { status: 200 };
}
