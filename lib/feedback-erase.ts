import "server-only";
import type { Query } from "./db";
import { bad, editNote, type Result } from "./report-edit";
import { unlinkVisit } from "./traffic";
import { isRecordId } from "./validate";

// Clears the email address, the message or both, and always what ties them to a device.
// The rest of the row stays, with a record of what was erased, to show that a message
// arrived and was handled. A sent message never changes, so there is no revision to check.
export async function eraseFeedback(q: Query, body: Record<string, unknown>): Promise<Result> {
  const { id, email, message } = body;
  if (!isRecordId(id) || typeof email !== "boolean" || typeof message !== "boolean")
    return bad("Invalid feedback action.");
  const note = await editNote(q, { editor: body.editor, reason: body.reason });
  if ("error" in note) return note;
  const [found] = await q("select ip_hash is not null or site_visit_id is not null as device from feedback where id = $1", [id]);
  if (!found) return bad("Message not found.", 404);
  if (!email && !message && !found.device) return bad("Choose what to erase.");
  const [saved] = await q(`with saved as (update feedback set
      email = case when $2::boolean then null else email end,
      message = case when $3::boolean then '' else message end,
      ip_hash = null, site_visit_id = null,
      erasures = erasures || jsonb_build_array(jsonb_build_object('at', now(), 'editor', $4::text, 'reason', $5::text,
        'erased', to_jsonb(array_remove(array[
          case when $2 and email is not null then 'email' end,
          case when $3 and message <> '' then 'message' end,
          case when ip_hash is not null or site_visit_id is not null then 'device' end], null))))
    where id = $1 and ($2 and email is not null or $3 and message <> '' or ip_hash is not null or site_visit_id is not null)
    returning id
    ), ${unlinkVisit("select site_visit_id from feedback where id in (select id from saved)")} select id from saved`, [id, email, message, note.editor, note.reason]);
  return saved ? { status: 200 } : bad("Someone else already erased this.", 409);
}
