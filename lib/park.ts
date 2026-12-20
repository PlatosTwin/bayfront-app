// Settings for the park and for the quality flags.
// PARK_LAT / PARK_LNG are approximate: check them on a map before launch.

export const PARK = {
  name: "Bayfront Park",
  town: "Mill Valley",
  lat: Number(process.env.PARK_LAT ?? 37.8931),
  lng: Number(process.env.PARK_LNG ?? -122.5207),
  // Reports farther than this from the park center get the "outside_park" flag.
  radiusM: Number(process.env.PARK_RADIUS_M ?? 500),
  timeZone: "America/Los_Angeles",
};

export const LIMITS = {
  maxCount: 500, // hard limit per field
  largeCount: 150, // above this, flag "large_count"
  daysBack: 7, // how far back a person may log a visit
  perIpPerHour: 20, // simple spam limit
  notes: 1000,
  feedback: 1500,
  // Leave room for the form and multipart headers in a single Vercel request.
  photos: 10,
  photoBytes: 380_000,
  photoEdge: 1440,
};

export const FEEDBACK_TYPES = ["Feedback", "Issue", "Idea"];

export const TEST_VISIT_MARKER = "##314##";

/** Distance in meters between two points (haversine). */
export function distanceM(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Today's date in the park's time zone, as YYYY-MM-DD. */
export function parkToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PARK.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** Visit times are local to the park, including for phones set to another time zone. */
export function visitTimes(now = new Date()) {
  const end = new Intl.DateTimeFormat("en-GB", {
    timeZone: PARK.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(now);
  const [hour, minute] = end.split(":").map(Number);
  // A report covers one calendar day. Keep the suggested start on that day.
  const from = Math.max(0, hour * 60 + minute - 30);
  const start = [Math.floor(from / 60), from % 60].map(n => String(n).padStart(2, "0")).join(":");
  return { date: parkToday(now), start, end };
}

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
