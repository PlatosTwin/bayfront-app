import "server-only";
import { ENTRY_IS_FINAL, IS_TEST_VISIT, PHOTOS_FIXED, type Query } from "./db";
import { LIMITS, TEST_VISIT_MARKER } from "./park";
import { privateJson } from "./organizer";
import { isUuid } from "./validate";
import { blurPhoto } from "./photo-blur";
import type { ReviewPhoto } from "./photo-review-types";

const eligible = `${ENTRY_IS_FINAL} and not excluded and not (${IS_TEST_VISIT})`;
const shared = `from entry_photos p join entries on entries.id = p.entry_id
  where p.public_id is not null and ${eligible}`;
export const pendingPhotos = `(select count(*)::int ${shared} and p.photo_reviewed_at is null)`;
const fields = `p.entry_id::text as entry, p.position, visit_date::text as day, p.public_id::text as "publicId",
  p.photo_reviewed_at is not null as reviewed, p.blur_circles as circles, p.original_jpeg is not null as blurred`;

export function reviewPhotos(q: Query) {
  return q(`select ${fields}, r.label from entry_photos p join entries on entries.id = p.entry_id
    join report_labels r on r.id = p.entry_id where p.public_id is not null and ${eligible}
    order by entries.created_at desc, entries.id desc, p.position`, [TEST_VISIT_MARKER]);
}

// Bind the editor to exactly the public version the organizer opened. Never read
// a replacement by position or let an old editor republish a hidden photo.
export async function reviewOriginal(q: Query, id: string) {
  const [row] = await q(`select coalesce(p.original_jpeg, p.jpeg) as image
    ${shared} and p.public_id = $2`, [TEST_VISIT_MARKER, id]);
  return row?.image as Uint8Array<ArrayBuffer> | undefined;
}

type Circles = ReviewPhoto["circles"];
function valid(circles: unknown): circles is Circles {
  return Array.isArray(circles) && circles.length <= 64 && circles.every(c =>
    Array.isArray(c) && c.length === 3 && c.every(Number.isFinite) && c[0] >= 0 && c[1] >= 0 && c[2] >= 2);
}

async function render(bytes: Uint8Array, circles: Circles) {
  const { default: sharp } = await import("sharp");
  const { data, info: { width, height } } = await sharp(bytes, { limitInputPixels: LIMITS.photoEdge ** 2 })
    .toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (circles.some(([x, y, r]) => x > width || y > height || r > Math.max(width, height))
    || circles.reduce((area, [, , r]) => area + r * r, 0) > 4_000_000) return null;
  const pixels = blurPhoto(new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), width, height, circles);
  const image = sharp(pixels, { raw: { width, height, channels: 4 } }).removeAlpha();
  for (const quality of [92, 82, 65, 45, 25]) {
    const full = await image.clone().jpeg({ quality }).toBuffer();
    if (full.length <= LIMITS.photoBytes) {
      const thumb = await image.resize(240, 240, { withoutEnlargement: true }).jpeg().toBuffer();
      return { full, thumb };
    }
  }
  throw Error("Photo exceeds the storage limit");
}

export async function reviewPhoto(q: Query, { publicId, circles }: Record<string, unknown>) {
  const stale = () => privateJson({ error: "This photo changed or is no longer public. Reload the photos and try again." }, 409);
  const invalid = () => privateJson({ error: "Check your circles. Use up to 64 circles inside the photo." }, 400);
  if (!isUuid(publicId) || !valid(circles)) return invalid();
  let copies;
  if (circles.length) {
    const original = await reviewOriginal(q, publicId);
    if (!original) return stale();
    try {
      copies = await render(original, circles);
    } catch {
      return privateJson({ error: "Couldn’t create the blurred photo. Your changes weren’t saved." }, 422);
    }
    if (!copies) return invalid();
  }

  // Lock the report before the photo, just like upload retries. Recheck the
  // public ID under lock. A review without marks must never undo a blur.
  const [photo] = await q(`with locked as (
    update entries set photo_attempt = ${PHOTOS_FIXED}
    where ${eligible} and id = (select entry_id from entry_photos where public_id = $2)
    returning id, visit_date
  )
  update entry_photos p set photo_reviewed_at = now(), blur_circles = $3::text::jsonb
    ${copies ? `, original_jpeg = coalesce(p.original_jpeg, p.jpeg),
      original_thumbnail = case when p.original_jpeg is null then p.thumbnail else p.original_thumbnail end,
      jpeg = $4, thumbnail = $5, public_id = gen_random_uuid()` : ""}
    from locked where p.entry_id = locked.id and p.public_id = $2
      ${copies ? "" : "and p.original_jpeg is null"}
    returning ${fields}, (select label from report_labels where id = p.entry_id) as label`, [TEST_VISIT_MARKER, publicId, JSON.stringify(circles), ...(copies ? [copies.full, copies.thumb] : [])]);
  return photo ? privateJson({ photo }) : stale();
}
