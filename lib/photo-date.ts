// Which button added a photo, and when it was taken. Only organizers see either one.
export type PhotoOrigin = { source: "camera" | "library"; takenAt: string | null };

const EXIF = [0x45, 0x78, 0x69, 0x66, 0, 0]; // "Exif", then two zero bytes. JPEG and HEIC files both use it.

// The date and time a photo was taken, as the camera's clock showed it: "2026-06-15T14:03". Null if
// the file doesn't say. This looks up one entry by its number, so it never reads the photo's location.
export function photoTakenAt(file: ArrayBuffer): string | null {
  const bytes = new Uint8Array(file);
  for (let at = bytes.indexOf(EXIF[0]); at >= 0; at = bytes.indexOf(EXIF[0], at + 1)) {
    if (!EXIF.every((byte, i) => bytes[at + i] === byte)) continue;
    try {
      const date = originalDate(new DataView(file, at + EXIF.length));
      if (date) return date;
    } catch { /* The file is cut short or damaged here. */ }
  }
  return null;
}

function originalDate(view: DataView) {
  const order = view.getUint16(0);
  if (order !== 0x4949 && order !== 0x4d4d) return null;
  const little = order === 0x4949;
  if (view.getUint16(2, little) !== 42) return null;
  const find = (directory: number, tag: number) => {
    for (let i = 0, n = view.getUint16(directory, little); i < n; i++) {
      const entry = directory + 2 + i * 12;
      if (view.getUint16(entry, little) === tag) return view.getUint32(entry + 8, little);
    }
    return null;
  };
  const details = find(view.getUint32(4, little), 0x8769);
  // DateTimeOriginal. The other dates in a file can say when it was edited or saved.
  const taken = details === null ? null : find(details, 0x9003);
  if (taken === null) return null;
  const text = String.fromCharCode(...Array.from({ length: 16 }, (_, i) => view.getUint8(taken + i)));
  const [, year, month, day, time] = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d)$/.exec(text) ?? [];
  const value = `${year}-${month}-${day}T${time}`;
  return isTakenAt(value) ? value : null;
}

// A real date and time to the minute. Cameras without a set clock write zeros.
export function isTakenAt(value: unknown): value is string {
  if (typeof value !== "string" || !/^(19|20)\d\d-\d\d-\d\dT\d\d:\d\d$/.test(value)) return false;
  const date = new Date(value + "Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

// What the page sent about one photo. Anything unexpected counts as unknown.
export function photoOrigin(value: unknown): { source: PhotoOrigin["source"] | null; takenAt: string | null } {
  const { source, takenAt } = (value ?? {}) as Record<string, unknown>;
  return { source: source === "camera" || source === "library" ? source : null, takenAt: isTakenAt(takenAt) ? takenAt : null };
}
