import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { LIMITS, PARK, addDays, distanceM, parkToday } from "@/lib/park";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function bad(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

function int(v: unknown) {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isInteger(n) ? n : NaN;
}

function text(v: unknown, max: number) {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, max);
  return t.length ? t : null;
}

function clientIp(req: Request) {
  const h = req.headers;
  return (
    h.get("fly-client-ip") ??
    h.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    h.get("x-real-ip") ??
    ""
  );
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return bad("The request was not valid JSON.");
  }

  const today = parkToday();
  const date = typeof body.date === "string" ? body.date : "";
  if (!DATE.test(date)) return bad("Pick a date.");
  if (date > today) return bad("The date can't be in the future.");
  if (date < addDays(today, -LIMITS.daysBack))
    return bad(`You can log visits from the last ${LIMITS.daysBack} days.`);

  const start = typeof body.start === "string" ? body.start : "";
  const end = typeof body.end === "string" ? body.end : "";
  if (!TIME.test(start) || !TIME.test(end)) return bad("Enter a start and end time.");
  if (end <= start) return bad("The end time must be after the start time.");

  const people = int(body.people);
  const withDogs = int(body.peopleWithDogs);
  const dogs = int(body.dogs);
  for (const n of [people, withDogs, dogs]) {
    if (!Number.isInteger(n) || n < 0 || n > LIMITS.maxCount)
      return bad(`Counts must be whole numbers from 0 to ${LIMITS.maxCount}.`);
  }
  if (people < 1) return bad("Count at least one person.");
  if (withDogs > people)
    return bad("People with dogs can't be more than the total number of people.");

  const name = text(body.name, 120);
  const email = text(body.email, 200);
  const phone = text(body.phone, 40);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    return bad("That email address doesn't look right.");

  // Optional location. The server works out the distance itself.
  let lat: number | null = null;
  let lng: number | null = null;
  let accuracy: number | null = null;
  let distance: number | null = null;
  const loc = body.location as Record<string, unknown> | null | undefined;
  if (loc && typeof loc.lat === "number" && typeof loc.lng === "number") {
    if (Math.abs(loc.lat) <= 90 && Math.abs(loc.lng) <= 180) {
      lat = loc.lat;
      lng = loc.lng;
      accuracy = typeof loc.accuracy === "number" ? loc.accuracy : null;
      distance = Math.round(distanceM(lat, lng, PARK.lat, PARK.lng));
    }
  }

  // Quality flags for later review. They never block a report.
  const flags: string[] = [];
  if (distance !== null && distance > PARK.radiusM) flags.push("outside_park");
  if (start < "05:00" || end > "22:00") flags.push("odd_hour");
  if (people > LIMITS.largeCount || dogs > LIMITS.largeCount) flags.push("large_count");
  if (dogs > 0 && withDogs === 0) flags.push("dogs_without_owners");

  const salt = process.env.IP_SALT ?? "bayfront-dev-salt";
  const ip = clientIp(req);
  const ipHash = ip ? createHash("sha256").update(salt + ip).digest("hex").slice(0, 32) : null;
  const ua = req.headers.get("user-agent")?.slice(0, 300) ?? null;

  const q = await db();

  if (ipHash) {
    const [{ n }] = (await q(
      `select count(*)::int as n from entries
       where ip_hash = $1 and created_at > now() - interval '1 hour'`,
      [ipHash],
    )) as { n: number }[];
    if (n >= LIMITS.perIpPerHour)
      return bad("Lots of reports from this device in the last hour. Try again later.", 429);
  }

  await q(
    `insert into entries
      (visit_date, start_time, end_time, people, people_with_dogs, dogs,
       name, email, phone, lat, lng, accuracy_m, distance_m, ip_hash, user_agent, flags)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [date, start, end, people, withDogs, dogs, name, email, phone,
     lat, lng, accuracy, distance, ipHash, ua, flags],
  );

  return Response.json({ ok: true }, { status: 201 });
}
