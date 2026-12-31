import "server-only";
import { COUNT_IS_HELD, IS_TEST_VISIT, missedDogs, PUBLIC_ENTRIES, REVIEW_FLAGS, SAME_TIME_DOGS, WITHIN_PARK, type Query } from "./db";
import { addDays, TEST_VISIT_MARKER } from "./park";
import { labelsFor, reportOrder } from "./records";
import { typoReason } from "./report-fields";
import type { ReportSort } from "./report-sort";

type Submission = {
  id: string; created_at: string; visit_date: string; start_time: string; end_time: string;
  people: number; people_with_dogs: number; dogs: number;
};

export type Overview = {
  days: { day: string; reports: number; people: number | null; withDogs: number | null; dogs: number | null }[];
  latest: (Submission & { label: string }) | null;
};

const visitFields = `id::text as id, to_json(created_at) as created_at, visit_date::text as visit_date,
  start_time, end_time, people, people_with_dogs, dogs`;
// Highs match the public ones, which leave out counts awaiting approval.
const counted = `not ${COUNT_IS_HELD}`;
const inPeriod = `visit_date between $2 and $3 and not (${IS_TEST_VISIT})`;

export async function overview(q: Query, today: string): Promise<Overview> {
  const from = addDays(today, -13);
  const [rows, latest] = await Promise.all([
    q(`select visit_date::text as day, count(*)::int as reports,
              max(people) filter (where ${counted}) as people,
              max(people_with_dogs) filter (where ${counted}) as "withDogs", max(dogs) filter (where ${counted}) as dogs
       from ${PUBLIC_ENTRIES} where ${inPeriod} group by visit_date`, [TEST_VISIT_MARKER, from, today]),
    q(`select ${visitFields}, (select label from report_labels where id = entries.id) as label from ${PUBLIC_ENTRIES} where visit_date <= $2 and not (${IS_TEST_VISIT})
       order by entries.created_at desc, entries.id desc limit 1`, [TEST_VISIT_MARKER, today]),
  ]);
  const daily = new Map((rows as Overview["days"]).map(row => [row.day, row]));
  const days = Array.from({ length: 14 }, (_, index) => {
    const day = addDays(from, index);
    return daily.get(day) ?? { day, reports: 0, people: null, withDogs: null, dogs: null };
  });
  return { days, latest: (latest[0] as Overview["latest"]) ?? null };
}

export type DayTotals = { reports: number; people: number | null; dogs: number | null };

export async function dayTotals(q: Query, day: string) {
  const [row] = await q(`select count(*)::int as reports, max(people) filter (where ${counted}) as people,
      max(dogs) filter (where ${counted}) as dogs
    from ${PUBLIC_ENTRIES} where ${inPeriod}`, [TEST_VISIT_MARKER, day, day]);
  return row as DayTotals;
}

// Lines for a new report's alert. Its counts can look like a typing mistake, or can suggest that an
// earlier report missed its dogs. Mention an earlier report once, in the first alert that shows it.
export async function typoNotes(q: Query, id: string): Promise<string[]> {
  const [report] = await q(`select people_with_dogs, dogs, ${SAME_TIME_DOGS} as same_time from entries where id = $1`, [id]) as
    { people_with_dogs: number; dogs: number; same_time: { id: string; dogs: number } | null }[];
  const earlier = await q(`select report.id::text as id from entries as report join entries as latest on latest.id = $2
    where ${missedDogs("report", "latest")} and report.id < latest.id and not report.excluded and report.checked_at is null
      and (report.undo_until is null or report.undo_until <= now()) and strpos(coalesce(report.notes, ''), $1) = 0
      and not exists (select 1 from entries as other where other.id < latest.id and ${missedDogs("report", "other")})
    order by report.id`, [TEST_VISIT_MARKER, id]);
  const labels = await labelsFor(q, [...earlier.map(row => String(row.id)), ...(report?.same_time ? [report.same_time.id] : [])]);
  const reason = report && typoReason(report.people_with_dogs, report.dogs, report.same_time, labels);
  return [
    ...(reason ? [`Possible typing mistake: ${reason}.`] : []),
    ...earlier.map(row => `Possible typing mistake in report #${labels[String(row.id)]}: no dogs there, but this report counted ${report.dogs} at the same time.`),
  ];
}

export type Coverage = {
  weekdays: { weekday: number; days: number; hours: number[] }[];
  daysCovered: number;
  reports: number;
};

export async function coverage(q: Query, today: string): Promise<Coverage> {
  const from = addDays(today, -29);
  // A report ending at 10:00 covers no part of the 10 AM hour. Count each
  // date once per hour even when several reports cover the same interval.
  const days = await q(`select visit_date::text as day, count(distinct id)::int as reports,
      array_agg(distinct hour) as hours
    from ${PUBLIC_ENTRIES} cross join lateral generate_series(
      left(start_time, 2)::int,
      left(end_time, 2)::int - case when right(end_time, 2) = '00' then 1 else 0 end
    ) as covered(hour)
    where ${inPeriod} group by visit_date`, [TEST_VISIT_MARKER, from, today]) as
    { day: string; reports: number; hours: number[] }[];

  const weekdays = Array.from({ length: 7 }, (_, weekday) => ({
    weekday, days: 0, hours: Array<number>(24).fill(0),
  }));
  // These are already Pacific calendar dates. Do not shift them to server time.
  const weekdayFor = (day: string) => weekdays[new Date(day + "T12:00:00Z").getUTCDay()];
  for (let i = 0; i < 30; i++) weekdayFor(addDays(from, i)).days++;
  let reports = 0;
  for (const row of days) {
    const weekday = weekdayFor(row.day);
    for (const hour of row.hours) weekday.hours[hour]++;
    reports += row.reports;
  }
  return { weekdays, daysCovered: days.length, reports };
}

type ReviewRow = Submission & { flags: string[]; within_park: boolean | null; matches: number; matching: string[] };
export type Quality = {
  reports: number; flagged: number; inside: number; outside: number; unknown: number;
  large: number; odd: number; typos: number; oldPhotos: number; duplicateGroups: number; duplicates: number; review: number; checked: number;
  page: number; pages: number; rows: ReviewRow[];
};

export async function quality(q: Query, today: string, requestedPage = 1, checked = false,
  sort: ReportSort = { column: "date", direction: "desc" }): Promise<Quality> {
  const pageSize = 20;
  const requested = Math.max(1, Math.floor(requestedPage) || 1);
  // A possible duplicate can also be flagged. Return it only once for review.
  const [summary] = await q(`with grouped as (
      select id, created_at, visit_date, start_time, end_time, people, people_with_dogs, dogs,
        ${REVIEW_FLAGS} as flags, cardinality(${REVIEW_FLAGS}) > 0 as flagged, ${WITHIN_PARK} as within_park,
        checked_at is not null as checked,
        count(*) over same_count as matches, min(id) over same_count as first_id,
        array_agg(id::text) over same_count as same_ids
      from ${PUBLIC_ENTRIES} where ${inPeriod}
      window same_count as (partition by visit_date, start_time, end_time, people, people_with_dogs, dogs)
    ), totals as (
      select count(*)::int as reports,
        count(*) filter (where flagged)::int as flagged,
        count(*) filter (where within_park)::int as inside,
        count(*) filter (where not within_park)::int as outside,
        count(*) filter (where within_park is null)::int as unknown,
        count(*) filter (where 'large_count' = any(flags))::int as large,
        count(*) filter (where 'odd_hour' = any(flags))::int as odd,
        count(*) filter (where 'possible_typo' = any(flags))::int as typos,
        count(*) filter (where 'older_photo' = any(flags))::int as "oldPhotos",
        count(*) filter (where matches > 1 and id = first_id)::int as "duplicateGroups",
        count(*) filter (where matches > 1)::int as duplicates,
        count(*) filter (where (flagged or matches > 1) and not checked)::int as review,
        count(*) filter (where (flagged or matches > 1) and checked)::int as checked
      from grouped
    ), review_page as (
      select ${visitFields}, review_flags as flags, within_park, matches,
        array_remove(same_ids, entries.id::text) as matching
      from (select id as review_id, flags as review_flags, within_park, flagged, checked, matches, first_id, same_ids from grouped) as review
        join entries on entries.id = review_id
      where (flagged or matches > 1) and checked = $6::boolean
      order by ${reportOrder(sort, { ties: ["end_time", "first_id", "entries.id"], same: "matches > 1" })}
      limit $4 offset (select least($5::int - 1, greatest(0, case when $6::boolean then totals.checked else review end - 1) / $4::int) * $4 from totals)
    )
    select totals.*, coalesce((select json_agg(review_page) from review_page), '[]') as rows from totals`,
  [TEST_VISIT_MARKER, addDays(today, -29), today, pageSize, Math.min(requested, 2147483647), checked]) as
    Omit<Quality, "page" | "pages">[];
  const pages = Math.max(1, Math.ceil((checked ? summary.checked : summary.review) / pageSize));
  return { ...summary, page: Math.min(requested, pages), pages };
}
