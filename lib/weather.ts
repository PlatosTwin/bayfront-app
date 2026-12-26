import "server-only";
import type { Conditions } from "./conditions";
import type { Query } from "./db";
import { reserve } from "./limits";
import { parseMetar } from "./metar";
import { writeDiagnostic } from "./monitor";
import { parkClock, parkToday, visitMidpoint } from "./park";
import { marsLightSeconds, sunTimes } from "./sky";

// Hourly airport reports from the National Weather Service. Requests name only an airport and a
// time range, so the service learns nothing about a visit or a visitor.
// Guide: https://aviationweather.gov/data/api/
const SOURCE = "https://aviationweather.gov/api/data/metar";

// Gnoss Field in Novato is the nearest airport to the park with current readings. Its rain gauge
// is no use: it recorded about 1 mm in January 2026, when Oakland had 74 mm and Kentfield 180 mm.
// Oakland is the nearest airport with a working gauge.
const AIR = "KDVO", RAIN = "KOAK";
// Oakland sends its hourly report at 53 minutes past. Each one gives the rain since the last.
const RAIN_MINUTE = 53;

const HOUR = 3_600_000;
const KEPT_HOURS = 29 * 24; // The service keeps 30 days.
const CHUNK_HOURS = 96; // The service sends at most 400 reports at once. Gnoss Field sends 72 a day.
const LATE_HOURS = 6; // Ask again for the latest hours, for reports that came late or were corrected.

type Metar = { obsTime: number; metarType: string; rawOb: string };

async function collect(q: Query, station: string) {
  const now = Date.now();
  const [{ latest }] = await q("select max(observed_at) as latest from weather_observations where station = $1", [station]);
  let from = Math.max(now - KEPT_HOURS * HOUR, latest ? (latest as Date).getTime() - LATE_HOURS * HOUR : 0);
  // Oldest first, so a failure partway leaves no gap behind the latest reading.
  while (from < now) {
    const to = Math.min(now, from + CHUNK_HOURS * HOUR);
    const params = new URLSearchParams({ ids: station, format: "json", hours: String(Math.ceil((to - from) / HOUR)),
      date: new Date(to).toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "_") });
    const res = await fetch(`${SOURCE}?${params}`, {
      cache: "no-store", headers: { "user-agent": "park-weather/1.0" }, signal: AbortSignal.timeout(10_000),
    });
    // 204 means no reports in this period.
    if (res.status !== 204 && !res.ok) throw new Error("Weather unavailable");
    const reports: Metar[] = res.status === 204 ? [] : await res.json();
    // A correction has the same time as the report it replaces, and comes first.
    const rows = [...new Map(reports.toReversed().map(report => [report.obsTime, report])).values()].map(report => {
      const { temperatureC, cloudCover, windFrom, windKnots, gustKnots, rainInches } = parseMetar(report.rawOb);
      return { observed_at: new Date(report.obsTime * 1000).toISOString(), hourly: report.metarType === "METAR",
        temperature_c: temperatureC, cloud_cover: cloudCover, wind_from: windFrom, wind_knots: windKnots,
        gust_knots: gustKnots, rain_in: rainInches, raw: report.rawOb };
    });
    await q(`insert into weather_observations
        (station, observed_at, hourly, temperature_c, cloud_cover, wind_from, wind_knots, gust_knots, rain_in, raw)
      select $1, r.* from json_to_recordset($2::text::json) as r(observed_at timestamptz, hourly boolean, temperature_c float8,
        cloud_cover text, wind_from int, wind_knots int, gust_knots int, rain_in float8, raw text)
      on conflict (station, observed_at) do update set hourly = excluded.hourly, temperature_c = excluded.temperature_c,
        cloud_cover = excluded.cloud_cover, wind_from = excluded.wind_from, wind_knots = excluded.wind_knots,
        gust_knots = excluded.gust_knots, rain_in = excluded.rain_in, raw = excluded.raw
      where weather_observations.raw <> excluded.raw`, [station, JSON.stringify(rows)]);
    from = to;
  }
}

// Runs after a response, when someone opens the site or reads the public data. A long quiet spell
// needs no schedule, because the next visitor brings back up to 29 days.
export async function refreshWeather(q: Query) {
  try {
    if (!await reserve(q, "weather", { max: 1, seconds: 600 })) return;
    for (const station of [AIR, RAIN]) await collect(q, station);
  } catch {
    await writeDiagnostic("weather_error");
  }
}

const mph = (knots: unknown) => knots === null ? null : Math.round(Number(knots) * 1.150779);
const compass = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
function windFrom(degrees: unknown, knots: unknown) {
  if (!knots) return null; // Calm, or no reading.
  return degrees === null ? "variable" : compass[Math.round(Number(degrees) / 22.5) % 16];
}

type Visit = { date: string; start: string; end: string };
export const visitOf = (row: Record<string, unknown>): Visit =>
  ({ date: String(row.visit_date), start: String(row.start_time), end: String(row.end_time) });

// Everything is worked out when a report is read, from its date and times. Nothing is saved with
// the report, so an organizer's correction to the times also corrects the weather.
export async function conditionsFor(q: Query, visits: Visit[]): Promise<Conditions[]> {
  const middles = visits.map(visit => visitMidpoint(visit.date, visit.start, visit.end));
  const rows = visits.length ? await q(
    `select air.*, rain.*
     from unnest($1::text[]) with ordinality as visit(middle, n)
     left join lateral (
       select observed_at, temperature_c, cloud_cover, wind_from, wind_knots, gust_knots from weather_observations
       where station = '${AIR}' and observed_at between middle::timestamptz - interval '1 hour' and middle::timestamptz + interval '1 hour'
       order by abs(extract(epoch from observed_at - middle::timestamptz)), observed_at limit 1
     ) as air on true
     -- The hourly report nearest the middle of the visit ends both periods. One missing hour leaves a total blank.
     left join lateral (select date_trunc('hour', middle::timestamptz - interval '${RAIN_MINUTE - 30} minutes') as hour) as last on true
     left join lateral (
       select case when count(rain_in) filter (where hour > last.hour - interval '12 hours') = 12
           then round((sum(rain_in) filter (where hour > last.hour - interval '12 hours'))::numeric, 2)::float8 end as rain_12h,
         case when count(rain_in) = 24 then round(sum(rain_in)::numeric, 2)::float8 end as rain_24h
       from (select distinct on (date_trunc('hour', observed_at)) date_trunc('hour', observed_at) as hour, rain_in
         from weather_observations where station = '${RAIN}' and hourly
           and observed_at >= last.hour - interval '23 hours' and observed_at < last.hour + interval '1 hour'
         order by date_trunc('hour', observed_at), observed_at desc) as hours
     ) as rain on true
     order by n`, [middles.map(middle => middle?.toISOString() ?? null)]) : [];

  const suns = new Map([...new Set(visits.map(visit => visit.date))].map(date => [date, sunTimes(date)]));
  return visits.map(({ date }, i) => {
    const row = rows[i], middle = middles[i];
    const observed = row.observed_at as Date | null;
    return {
      weather: {
        temperatureF: row.temperature_c === null ? null : Math.round(Number(row.temperature_c) * 1.8 + 32),
        cloudCover: row.cloud_cover as string | null,
        windMph: mph(row.wind_knots), windGustMph: mph(row.gust_knots), windFrom: windFrom(row.wind_from, row.wind_knots),
        rain12hIn: row.rain_12h as number | null, rain24hIn: row.rain_24h as number | null,
        observedAt: observed && `${parkToday(observed)} ${parkClock.format(observed)}`,
        station: observed && AIR, rainStation: row.rain_12h === null && row.rain_24h === null ? null : RAIN,
      },
      ...suns.get(date)!,
      marsLightSeconds: middle && marsLightSeconds(middle),
    };
  });
}
