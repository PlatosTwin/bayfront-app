import { db, IS_TEST_VISIT, PUBLIC_ENTRIES } from "@/lib/db";
import { reserve } from "@/lib/limits";
import { LIMITS, TEST_VISIT_MARKER } from "@/lib/park";
import { isUuid } from "@/lib/validate";

// Private attachments have no public ID, even if someone knows the entry number.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const thumb = searchParams.get("thumb") === "";
  // The shared cache keeps a copy per address, so accept only the two the app uses.
  if (!isUuid(id) || searchParams.size !== (thumb ? 1 : 0))
    return new Response(null, { status: 404 });

  const q = await db();
  const read = (column: string) => q(
    `select ${column} from (
       select case when $3 then thumbnail else jpeg end as image
       from entry_photos join ${PUBLIC_ENTRIES} on entries.id = entry_photos.entry_id
       where public_id = $2 and not (${IS_TEST_VISIT})
     ) as photo`,
    [TEST_VISIT_MARKER, id, thumb],
  );
  const [found] = await read("octet_length(image) as bytes");
  if (!found?.bytes) return new Response(null, { status: 404 });
  // Heavy photo traffic could otherwise suspend the database, and the counts with it.
  if (!await reserve(q, "photo-reads", { max: LIMITS.photoReadBytesPerDay, seconds: 86_400 }, Number(found.bytes)))
    return new Response(null, { status: 503, headers: { "cache-control": "no-store" } });
  const [row] = await read("image");
  if (!row?.image) return new Response(null, { status: 404 });

  return new Response(row.image as Uint8Array<ArrayBuffer>, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "public, max-age=300",
      // Vercel serves repeat views, so they don't each read the photo from the database.
      // After a photo is made private, its direct link can work for up to this long.
      "vercel-cdn-cache-control": "max-age=3600",
      "x-content-type-options": "nosniff",
    },
  });
}
