import { db, FINAL_ENTRIES, IS_TEST_VISIT } from "@/lib/db";
import { TEST_VISIT_MARKER } from "@/lib/park";
import { isUuid } from "@/lib/validate";

// Private attachments have no public ID, even if someone knows the entry number.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id))
    return new Response(null, { status: 404 });

  const thumb = new URL(req.url).searchParams.has("thumb");
  const q = await db();
  const [row] = await q(
    `select case when $3 then thumbnail else jpeg end as image
     from entry_photos join ${FINAL_ENTRIES} on entries.id = entry_photos.entry_id
     where public_id = $2 and not (${IS_TEST_VISIT})`,
    [TEST_VISIT_MARKER, id, thumb],
  );
  if (!row?.image) return new Response(null, { status: 404 });

  return new Response(row.image as Uint8Array<ArrayBuffer>, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
