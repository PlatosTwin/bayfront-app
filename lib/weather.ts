import "server-only";
import { gunzipSync } from "node:zlib";
import type { Conditions } from "./conditions";
import type { Query } from "./db";
import { type Grid, picturePoint, plainPoint } from "./grib";
import { reserve } from "./limits";
import { writeDiagnostic } from "./monitor";
import { parkClock, parkToday, visitMidpoint } from "./park";
import { marsLightSeconds, sunTimes } from "./sky";

// The National Weather Service estimates the weather everywhere for every hour, from weather
// stations, radar and satellites. No official station in Mill Valley measures all of this.
// Each map's point is the one nearest the park, and each map appears within about an hour.

// Temperature, clouds and wind: points 1.6 miles apart. The nearest is 0.4 miles away, at 37.8896, -122.5263.
// Guide: https://emc.ncep.noaa.gov/emc/pages/numerical_forecast_systems/rtma.php
const AIR = "https://noaa-rtma-pds.s3.amazonaws.com", AIR_POINT = 1_810_658;
const AIR_GRID: Grid = { kind: "lambert", columns: 2345, rows: 1597, first: [19_228_976, 233_723_448] };
// Rain: points 0.6 miles apart. The nearest is 0.2 miles away, at 37.895, -122.525.
// Guide: https://www.nssl.noaa.gov/projects/mrms/
const RAIN = "https://noaa-mrms-pds.s3.amazonaws.com/CONUS/MultiSensor_QPE_01H_Pass2_00.00", RAIN_POINT = 11_970_747;
const RAIN_GRID: Grid = { kind: "latitude", columns: 7000, rows: 3500, first: [54_995_000, 230_005_000] };

const FIELDS = { temperature: "TMP:2 m above ground", clouds: "TCDC:entire atmosphere",
  windFrom: "WDIR:10 m above ground", wind: "WIND:10 m above ground", gust: "GUST:10 m above ground" };
const HEADER_BYTES = 256;

const HOURS_AT_ONCE = 48, BATCH = 6;

// Requests name only an hour and a place on the map, so the service learns nothing about a visit or
// a visitor. The site asks for every hour of the day, not only the hours with visits.
async function download(url: string, first?: number, last?: number) {
  const res = await fetch(url, {
    cache: "no-store", signal: AbortSignal.timeout(15_000),
    headers: { "user-agent": "park-weather/1.0", ...(first !== undefined && { range: `bytes=${first}-${last}` }) },
  });
  if (res.status === 404) return null; // Not published yet, or never.
  if (res.status !== (first === undefined ? 200 : 206)) throw new Error("Weather unavailable");
  return Buffer.from(await res.arrayBuffer());
}

async function airAt(day: string, hour: string) {
  const url = `${AIR}/rtma2p5.${day}/rtma2p5.t${hour}z.2dvaranl_ndfd.grb2_wexp`;
  const contents = (await download(`${url}.idx`))?.toString().split("\n");
  if (!contents) return null;
  // Each record is about 6 MB. Its header says where to find the park's few bytes.
  const values = await Promise.all(Object.entries(FIELDS).map(async ([name, field]) => {
    const line = contents.find(line => line.includes(`:${field}`));
    if (!line) return [name, null];
    const start = Number(line.split(":")[1]);
    const header = await download(url, start, start + HEADER_BYTES - 1);
    const place = header && plainPoint(header, AIR_GRID, AIR_POINT);
    const bytes = place && await download(url, start + place.first, start + place.last);
    return [name, bytes ? place.decode(bytes) : null];
  }));
  return Object.fromEntries(values) as Record<keyof typeof FIELDS, number | null>;
}

async function rainAt(day: string, hour: string) {
  const file = await download(`${RAIN}/${day}/MRMS_MultiSensor_QPE_01H_Pass2_00.00_${day}-${hour}0000.grib2.gz`);
  const millimeters = file && picturePoint(gunzipSync(file), RAIN_GRID, RAIN_POINT);
  return millimeters === null || millimeters < 0 ? null : millimeters; // Below zero means no reading.
}

async function readHour(time: Date) {
  const day = time.toISOString().slice(0, 10).replaceAll("-", ""), hour = time.toISOString().slice(11, 13);
  const [air, rain] = await Promise.all([airAt(day, hour), rainAt(day, hour)]);
  return { hour: time.toISOString(), temperature_c: air?.temperature != null ? air.temperature - 273.15 : null,
    cloud_percent: air?.clouds ?? null, wind_from: air?.windFrom ?? null, wind_ms: air?.wind ?? null,
    gust_ms: air?.gust ?? null, rain_mm: rain };
}

// Runs after a response, when someone opens the site or reads the public data. A long quiet spell
// needs no schedule, because the weather service keeps every past hour.
export async function refreshWeather(q: Query) {
  try {
    if (!await reserve(q, "weather", { max: 1, seconds: 600 })) return;
    // Covers 24 hours of rain before the first visit. A missing reading is tried again for three
    // days. Newest first, because recent visits are read most.
    const due = await q(`select hour from generate_series(
        date_trunc('hour', (select min(visit_date) from entries)::timestamp at time zone 'America/Los_Angeles' - interval '24 hours'),
        date_trunc('hour', now()), interval '1 hour') as hours(hour)
      left join park_weather using (hour)
      where fetched_at is null
        or (fetched_at < hour + interval '3 days' and (temperature_c is null or rain_mm is null))
      order by hour desc limit ${HOURS_AT_ONCE}`);
    let failed = false;
    for (let i = 0; i < due.length; i += BATCH) {
      const results = await Promise.allSettled(due.slice(i, i + BATCH).map(row => readHour(row.hour as Date)));
      const rows = results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      await q(`insert into park_weather (hour, temperature_c, cloud_percent, wind_from, wind_ms, gust_ms, rain_mm)
        select * from json_to_recordset($1::text::json) as r(hour timestamptz, temperature_c float8, cloud_percent float8,
          wind_from float8, wind_ms float8, gust_ms float8, rain_mm float8)
        on conflict (hour) do update set fetched_at = now(),
          temperature_c = coalesce(excluded.temperature_c, park_weather.temperature_c),
          cloud_percent = coalesce(excluded.cloud_percent, park_weather.cloud_percent),
          wind_from = coalesce(excluded.wind_from, park_weather.wind_from),
          wind_ms = coalesce(excluded.wind_ms, park_weather.wind_ms),
          gust_ms = coalesce(excluded.gust_ms, park_weather.gust_ms),
          rain_mm = coalesce(excluded.rain_mm, park_weather.rain_mm)`, [JSON.stringify(rows)]);
      failed ||= rows.length < results.length;
      if (!rows.length) break; // No answer at all. A later refresh tries again.
    }
    if (failed) await writeDiagnostic("weather_error");
  } catch {
    await writeDiagnostic("weather_error");
  }
}

const rounded = (value: unknown, scale = 1) => value === null ? null : Math.round(Number(value) * scale);
const mph = (metersPerSecond: unknown) => rounded(metersPerSecond, 2.236936);
const compass = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

type Visit = { date: string; start: string; end: string };
export const visitOf = (row: Record<string, unknown>): Visit =>
  ({ date: String(row.visit_date), start: String(row.start_time), end: String(row.end_time) });

// Everything is worked out when a report is read, from its date and times. Nothing is saved with
// the report, so an organizer's correction to the times also corrects the weather.
export async function conditionsFor(q: Query, visits: Visit[]): Promise<Conditions[]> {
  const middles = visits.map(visit => visitMidpoint(visit.date, visit.start, visit.end));
  // The hour nearest the middle of the visit. One missing hour leaves a rain total blank.
  const rows = visits.length ? await q(
    `select air.*, rain.*
     from unnest($1::text[]) with ordinality as visit(middle, n)
     left join lateral (select date_trunc('hour', middle::timestamptz + interval '30 minutes') as nearest) as time on true
     left join park_weather as air on air.hour = nearest
       and coalesce(temperature_c, cloud_percent, wind_ms, air.rain_mm) is not null
     left join lateral (
       select round((sum(rain_mm) filter (where hour = nearest) / 25.4)::numeric, 2)::float8 as rain_1h,
         case when count(rain_mm) filter (where hour > nearest - interval '12 hours') = 12
           then round((sum(rain_mm) filter (where hour > nearest - interval '12 hours') / 25.4)::numeric, 2)::float8 end as rain_12h,
         case when count(rain_mm) = 24 then round((sum(rain_mm) / 25.4)::numeric, 2)::float8 end as rain_24h
       from park_weather where hour > nearest - interval '24 hours' and hour <= nearest
     ) as rain on true
     order by n`, [middles.map(middle => middle?.toISOString() ?? null)]) : [];

  const suns = new Map([...new Set(visits.map(visit => visit.date))].map(date => [date, sunTimes(date)]));
  return visits.map(({ date }, i) => {
    const row = rows[i], middle = middles[i];
    const wind = mph(row.wind_ms), hour = row.hour as Date | null;
    return {
      weather: {
        temperatureF: row.temperature_c === null ? null : Math.round(Number(row.temperature_c) * 1.8 + 32),
        cloudCoverPercent: rounded(row.cloud_percent), windMph: wind, windGustMph: mph(row.gust_ms),
        // No direction for still air.
        windFrom: wind && row.wind_from !== null ? compass[Math.round(Number(row.wind_from) / 22.5) % 16] : null,
        rain1hIn: row.rain_1h as number | null, rain12hIn: row.rain_12h as number | null, rain24hIn: row.rain_24h as number | null,
        hour: hour && `${parkToday(hour)} ${parkClock.format(hour)}`,
      },
      ...suns.get(date)!,
      marsLightSeconds: middle && marsLightSeconds(middle),
    };
  });
}
