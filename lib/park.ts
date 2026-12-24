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
  perIpPerHour: 20, // simple spam limit
  notes: 1000,
  feedback: 1500,
  // Leave room for the form and multipart headers in a single Vercel request.
  photos: 10,
  photoBytes: 380_000,
  photoEdge: 1440,
};

export const FEEDBACK_TYPES = ["Feedback", "Issue", "Idea"];
export const REVIEW_REQUEST = "Data quality";
export const INBOX_CATEGORIES = [...FEEDBACK_TYPES, REVIEW_REQUEST];

export const TEST_VISIT_MARKER = "##314##";

const DAY_MS = 24 * 60 * 60_000;
const VISIT_AGE_MS = 2 * DAY_MS;
export const VISIT_AGE_MESSAGE = "You can log visits that started within the past 48 hours only.";
export const INVALID_START_MESSAGE = "That start time doesn’t exist on this date in Pacific time.";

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

const parkDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: PARK.timeZone, year: "numeric", month: "2-digit", day: "2-digit",
});
const parkClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: PARK.timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

/** Today's date in the park's time zone, as YYYY-MM-DD. */
export function parkToday(now = new Date()) {
  return parkDateFormat.format(now);
}

export function oldestVisitDate(now: Date) {
  return parkToday(new Date(now.getTime() - VISIT_AGE_MS));
}

function parkWallTime(timestamp: number) {
  const time = new Date(timestamp);
  return Date.parse(`${parkToday(time)}T${parkClock.format(time)}:00Z`);
}

export function visitStartError(date: string, start: string, now: Date) {
  if (date < oldestVisitDate(now)) return VISIT_AGE_MESSAGE;
  const wallTime = Date.parse(`${date}T${start}:00Z`);
  // Sample both sides of a possible daylight-saving change. Round-trip each
  // candidate to reject skipped times, and use the earlier repeated time.
  const times = [wallTime - DAY_MS, wallTime + DAY_MS]
    .map(sample => wallTime + sample - parkWallTime(sample))
    .filter(candidate => parkWallTime(candidate) === wallTime);
  if (!times.length) return INVALID_START_MESSAGE;
  if (Math.min(...times) < now.getTime() - VISIT_AGE_MS) return VISIT_AGE_MESSAGE;
  return null;
}

export const VISIT_STEP_MINUTES = 5;

function timeOfDay(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, "0")).join(":");
}

/** Round to the nearest step in park time: 2:07 becomes 2:05, and 2:08 becomes 2:10. */
export function visitTimes(now = new Date()) {
  const local = parkClock.format(now);
  const [hour, minute] = local.split(":").map(Number);
  const nearest = Math.round((hour * 60 + minute) / VISIT_STEP_MINUTES) * VISIT_STEP_MINUTES;
  // A report covers one calendar day. The last minutes of the day round down,
  // and the suggested start stays on that day.
  const to = Math.min(nearest, 24 * 60 - VISIT_STEP_MINUTES);
  return { date: parkToday(now), start: timeOfDay(Math.max(0, to - 30)), end: timeOfDay(to) };
}

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function trimLeadingEmptyDays<T>(days: T[], hasData: (day: T) => boolean): T[] {
  const first = days.findIndex(hasData);
  return first < 0 ? [] : days.slice(first);
}
