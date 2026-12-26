// Settings for the park and for the quality flags.
// PARK_LAT / PARK_LNG set the point that distance_m is measured from. The default is about 150 m
// outside the park. The inside-park check uses the boundary in lib/bayfront-park.json instead.

export const PARK = {
  name: "Bayfront Park",
  town: "Mill Valley",
  lat: Number(process.env.PARK_LAT ?? 37.8931),
  lng: Number(process.env.PARK_LNG ?? -122.5207),
  timeZone: "America/Los_Angeles",
};

// The address in link previews and alert emails, even if Vercel has another domain set.
export const SITE_URL = "https://bayfront-app.vercel.app";

export const LIMITS = {
  maxCount: 500, // hard limit per field
  warnCount: 50,
  confirmMinutes: 60,
  maxMinutes: 120,
  // Signs of a possible typing mistake. Mill Valley allows one person at most six dogs.
  dogsPerPerson: 6,
  missedDogs: 10, // a report of no dogs beside another that counted at least this many
  sameTimeMinutes: 10, // how long the two visits must overlap
  largeCount: 150, // above this, flag "large_count" and hold the count for approval
  perIpPerHour: 20, // simple spam limit
  feedbackPerIpPerHour: 10,
  sessionsPerIpPerHour: 60, // new activity sessions, not taps within one
  signInsPer15Minutes: 100, // organizer sign-in attempts from everyone together
  alertsPerHour: 20,
  alertsPerDay: 80, // Resend's free plan sends 100 a day
  name: 120,
  email: 200,
  phone: 40,
  notes: 1000,
  feedback: 1500,
  // Leave room for the form and multipart headers in a single Vercel request.
  photos: 10,
  photoBytes: 380_000,
  // Photos share the database with the counts. This keeps them from filling it.
  photoBytesPerDay: 25_000_000,
  // Photos read from the database, not repeat views that Vercel serves.
  photoReadBytesPerDay: 150_000_000,
  photoEdge: 1440,
};

export const FEEDBACK_TYPES = ["Feedback", "Issue", "Idea"];
export const REVIEW_REQUEST = "Data quality";
export const INBOX_CATEGORIES = [...FEEDBACK_TYPES, REVIEW_REQUEST];

export const TEST_VISIT_MARKER = "##314##";

const DAY_MS = 24 * 60 * 60_000;
const VISIT_AGE_MS = 2 * DAY_MS;
export const VISIT_AGE_MESSAGE = "You can log visits that started within the past 48 hours only.";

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
export const parkClock = new Intl.DateTimeFormat("en-GB", {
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

export function parkTimestamp(date: string, time: string) {
  const wallTime = Date.parse(`${date}T${time}:00Z`);
  if (!Number.isFinite(wallTime)) return NaN;
  // Sample both sides of a possible daylight-saving change. Round-trip each
  // candidate to reject skipped times, and use the earlier repeated time.
  const times = [wallTime - DAY_MS, wallTime + DAY_MS]
    .map(sample => wallTime + sample - parkWallTime(sample))
    .filter(candidate => parkWallTime(candidate) === wallTime);
  return times.length ? Math.min(...times) : NaN;
}

// Pacific clock changes happen before 3 AM. Keep the wall-clock span
// for older reports whose end time falls in a skipped hour.
export function visitDuration(date: string, start: string, end: string) {
  if (start < "03:00") {
    const elapsed = (parkTimestamp(date, end) - parkTimestamp(date, start)) / 60_000;
    if (Number.isFinite(elapsed)) return elapsed;
  }
  return (Date.parse(`${date}T${end}:00Z`) - Date.parse(`${date}T${start}:00Z`)) / 60_000;
}

/** Halfway between the start and end of a visit, or null if the start time never happened. */
export function visitMidpoint(date: string, start: string, end: string) {
  const middle = new Date(parkTimestamp(date, start) + visitDuration(date, start, end) * 30_000);
  return Number.isNaN(middle.getTime()) ? null : middle;
}

type VisitCheck =
  | { duration: number; error?: undefined; field?: undefined }
  | { duration: number; error: string; field: "date" | "start" | "end" };

// Organizers can correct older visits, so they skip the 48-hour logging window.
export function visitCheck(date: string, start: string, end: string, now: Date, recentOnly = true): VisitCheck {
  if (date > parkToday(now)) return { duration: 0, field: "date", error: "The date can’t be in the future." };
  if (recentOnly && date < oldestVisitDate(now)) return { duration: 0, field: "date", error: VISIT_AGE_MESSAGE };
  const from = parkTimestamp(date, start);
  if (!Number.isFinite(from)) 
    return { duration: 0, field: "start", error: "That start time doesn’t exist on this date in Pacific time." };
  if (recentOnly && from < now.getTime() - VISIT_AGE_MS) return { duration: 0, field: "start", error: VISIT_AGE_MESSAGE };
  if (from > now.getTime()) return { duration: 0, field: "start", error: "The start time can’t be in the future." };
  const to = parkTimestamp(date, end);
  if (!Number.isFinite(to))
    return { duration: 0, field: "end", error: "That end time doesn’t exist on this date in Pacific time." };
  if (to > now.getTime()) return { duration: 0, field: "end", error: "The end time can’t be in the future." };
  if (to <= from) return { duration: 0, field: "end", error: "Choose an end time after the start time." };
  const duration = (to - from) / 60_000;
  if (duration > LIMITS.maxMinutes) return { duration, field: "end", error: "A visit can last at most 2 hours." };
  return { duration };
}

export function countError(people: number, withDogs: number, dogs: number) {
  for (const n of [people, withDogs, dogs]) {
    if (!Number.isInteger(n) || n < 0 || n > LIMITS.maxCount)
      return `Counts must be whole numbers from 0 to ${LIMITS.maxCount}.`;
  }
  if (people < 1) return "Count at least one person.";
  if (withDogs > people) return "People with dogs can't be more than the total number of people.";
  if (dogs > 0 && withDogs === 0) return "Count at least one person with a dog first.";
  if (withDogs > 0 && dogs === 0) return "Count at least one dog, or set People with dogs to 0.";
  return null;
}

// Quality flags for later review. They never block a report. The location and
// typing mistake flags are worked out when a report is read. See REVIEW_FLAGS in db.ts.
export function reviewFlags(visit: { start: string; end: string; people: number; dogs: number }) {
  const flags: string[] = [];
  if (visit.start < "05:00" || visit.end > "22:00") flags.push("odd_hour");
  if (visit.people > LIMITS.largeCount || visit.dogs > LIMITS.largeCount) flags.push("large_count");
  return flags;
}

// The form asks about this before saving, and organizers see it as a possible typing mistake.
export const manyDogsEach = (withDogs: number, dogs: number) => dogs > LIMITS.dogsPerPerson * withDogs;

export type VisitWarning = { icon: "clock" | "people" | "paw" | "user"; message: string; detail?: string };

// Each warning is a separate thing to check, with its own icon in the form.
export function visitWarnings(duration: number, people: number, withDogs: number, dogs: number, times: string) {
  const warnings: VisitWarning[] = [];
  if (duration > LIMITS.confirmMinutes) warnings.push({
    icon: "clock", message: `That was a long visit (${duration} minutes).`, detail: "Are you sure you were at the park that long?",
  });
  if (people > LIMITS.warnCount) warnings.push({
    icon: "people", message: `You counted ${people} people.`, detail: "Is that total right?",
  });
  // One question covers both dog checks, so a high count is never asked about twice.
  if (manyDogsEach(withDogs, dogs)) warnings.push({
    icon: "paw", message: `You counted ${dogs} dogs for ${withDogs} ${withDogs === 1 ? "person" : "people"} with dogs.`,
    detail: "Is that right?",
  });
  else if (dogs > LIMITS.warnCount) warnings.push({
    icon: "paw", message: `You counted ${dogs} dogs.`, detail: "Is that total right?",
  });
  // The form adds a reminder of who to count.
  if (people === 1) warnings.push({ icon: "user", message: `Are you sure you were the only person at the park ${times}?` });
  return warnings;
}

export const VISIT_STEP_MINUTES = 5;

function timeOfDay(minutes: number) {
  return [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, "0")).join(":");
}

/** Use the most recent five-minute mark so Now never suggests a future visit. */
export function visitTimes(now = new Date(), duration = 30) {
  const date = parkToday(now);
  const [hour, minute] = parkClock.format(now).split(":").map(Number);
  const end = timeOfDay(hour * 60 + minute - minute % VISIT_STEP_MINUTES);
  const from = new Date(parkTimestamp(date, end) - duration * 60_000);
  const start = parkToday(from) === date ? parkClock.format(from) : "00:00";
  return { date, start, end };
}

// A shortcut must represent the full interval on one Pacific date. The form
// can't express a visit across midnight or distinguish repeated fall-back times.
export function recentVisit(now: Date, duration: number) {
  const visit = visitTimes(now, duration);
  const { date, start, end } = visit;
  if (start >= end || visitDuration(date, start, end) !== duration) return null;
  if (now.getTime() - parkTimestamp(date, end) >= VISIT_STEP_MINUTES * 60_000) return null;
  return visit;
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
