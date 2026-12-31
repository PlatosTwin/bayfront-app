import "server-only";
import { createHash } from "node:crypto";
import { PARK_AREAS } from "./boundary";
import { MONITOR_SCHEMA } from "./monitor-schema";
import { LIMITS, TEST_VISIT_MARKER } from "./park";

// One small query function. In production it talks to Postgres through
// DATABASE_URL (Neon on Vercel, or Fly Postgres). Without DATABASE_URL it
// uses PGlite, an in-process Postgres stored in ./.data, so local
// development needs no setup. The SQL is the same in both cases.

type Row = Record<string, unknown>;
export type Query = (text: string, params?: unknown[]) => Promise<Row[]>;

// Bind TEST_VISIT_MARKER as $1. Deriving this from the saved note also covers
// older visits without rewriting reports or creating a second source of truth.
export const IS_TEST_VISIT = "strpos(coalesce(entries.notes, ''), $1) > 0";

// A report is durable on insert. Readers see it automatically when Undo expires,
// even if the browser closes or the server stops before its alert runs.
export const ENTRY_IS_FINAL = "(undo_until is null or undo_until <= now())";
export const FINAL_ENTRIES = `(select * from entries where ${ENTRY_IS_FINAL}) as entries`;
// What the public and the summaries can see. Organizers can exclude a report from both.
export const PUBLIC_ENTRIES = `(select * from entries where ${ENTRY_IS_FINAL} and not excluded) as entries`;
// A very large count stays out of the daily highs until an organizer approves it.
export const COUNT_IS_HELD = `(not count_approved and greatest(people, dogs) > ${LIMITS.largeCount})`;

// The one test for "inside the park", shared by the public CSV and Admin. True inside or on
// the boundary, false outside, null without a location.
export const WITHIN_PARK = `(${PARK_AREAS.map(area =>
  `'(${area.map(([x, y]) => `(${x},${y})`).join(",")})'::polygon @> point(entries.lng, entries.lat)`).join(" or ")})`;

// True when one report has no dogs, but another real report from the same time counted many.
// Both arguments are table names. A count awaiting approval is no basis for doubting another.
export const missedDogs = (report: string, other: string) => `(${report}.dogs = 0 and ${other}.dogs >= ${LIMITS.missedDogs}
  and ${other}.visit_date = ${report}.visit_date and ${other}.id <> ${report}.id
  and least(${report}.end_time, ${other}.end_time)::time - greatest(${report}.start_time, ${other}.start_time)::time
    >= interval '${LIMITS.sameTimeMinutes} minutes'
  and (${other}.undo_until is null or ${other}.undo_until <= now()) and not ${other}.excluded
  and (${other}.count_approved or greatest(${other}.people, ${other}.dogs) <= ${LIMITS.largeCount})
  and strpos(coalesce(${other}.notes, ''), '${TEST_VISIT_MARKER}') = 0)`;
// The report that makes a count of no dogs look like a possible mistake, or null.
export const SAME_TIME_DOGS = `(select json_build_object('id', other.id::text, 'dogs', other.dogs)
  from entries as other where ${missedDogs("entries", "other")} order by other.dogs desc, other.id limit 1)`;
// A possible typing mistake, never proof of one. It doesn't change the report or what the public sees.
export const POSSIBLE_TYPO = `(entries.dogs > ${LIMITS.dogsPerPerson} * entries.people_with_dogs
  or exists (select 1 from entries as other where ${missedDogs("entries", "other")}))`;

// A browser ID counts for two years from the moment its report was saved. Reads check this too,
// so an expired ID is never used, even before forgetOldDetails clears it.
export const BROWSER_ID_LASTS = "interval '2 years'";
// Other reports saved from the same browser profile: how many, and the latest five.
export const SAME_BROWSER = `(select json_build_object('total', count(*)::int,
    'ids', coalesce((array_agg(other.id::text order by other.id desc))[1:5], '{}'))
  from entries as other where other.browser_id = entries.browser_id and other.id <> entries.id
    and least(entries.created_at, other.created_at) > now() - ${BROWSER_ID_LASTS}
    and (other.undo_until is null or other.undo_until <= now()))`;

// A photo dated before the day of the visit. The camera's clock can be wrong, so this is a reason
// to look, not proof. A missing date is common and means nothing.
export const OLDER_PHOTO = `exists (select 1 from entry_photos
  where entry_photos.entry_id = entries.id and entry_photos.taken_at < entries.visit_date)`;

// The time and count flags are saved with a report. Work out the others when it is read.
// The location flag then always agrees with within_park, for older reports too, and a
// later report can show that an earlier one may have missed its dogs.
export const REVIEW_FLAGS = `(case when not ${WITHIN_PARK} then array['outside_park'] else '{}'::text[] end
  || array_remove(entries.flags, 'outside_park')
  || case when ${POSSIBLE_TYPO} then array['possible_typo'] else '{}'::text[] end
  || case when ${OLDER_PHOTO} then array['older_photo'] else '{}'::text[] end)`;

// Lock photos after an organizer removes or blurs them. No late retry may replace them.
export const PHOTOS_FIXED = 2_000_000_000;

const SCHEMA = [
  `create table if not exists schema_versions (version text primary key)`,
  `create table if not exists entries (
    id bigserial primary key,
    created_at timestamptz not null default now(),
    visit_date date not null,
    start_time text not null,
    end_time text not null,
    people integer not null,
    people_with_dogs integer not null,
    dogs integer not null,
    name text,
    email text,
    phone text,
    lat double precision,
    lng double precision,
    accuracy_m double precision,
    distance_m double precision,
    ip_hash text,
    user_agent text,
    flags text[] not null default '{}'
  )`,
  `create index if not exists entries_visit_date on entries (visit_date)`,
  // The browser session that sent the report or feedback. No foreign key: the row
  // can be saved before its session row, and must outlive it.
  `alter table entries add column if not exists notes text,
      add column if not exists site_visit_id uuid,
      add column if not exists undo_hash text,
      add column if not exists undo_until timestamptz,
      add column if not exists quality_flagged boolean not null default false,
      add column if not exists public_report_id uuid not null default gen_random_uuid()`,
  `create unique index if not exists entries_undo_hash on entries (undo_hash)`,
  `create unique index if not exists entries_public_report_id on entries (public_report_id)`,
  `create table if not exists feedback (
    id bigserial primary key,
    created_at timestamptz not null default now(),
    category text not null,
    message text not null,
    email text,
    ip_hash text
  )`,
  `create index if not exists feedback_ip_created on feedback (ip_hash, created_at)`,
  `alter table feedback add column if not exists is_read boolean not null default false,
      add column if not exists resolved boolean not null default false,
      add column if not exists site_visit_id uuid,
      add column if not exists report_entry_id bigint references entries(id) on delete set null`,
  `alter table feedback add column if not exists archived boolean not null default false`,
  // Who erased what from a message, when and why. Never the erased values.
  `alter table feedback add column if not exists erasures jsonb not null default '[]'`,
  // Organizer corrections. The revision stops one edit from silently replacing another.
  `alter table entries add column if not exists revision integer not null default 0`,
  // An organizer looked at this report, so it leaves the review queue until an edit.
  `alter table entries add column if not exists checked_by text,
      add column if not exists checked_at timestamptz`,
  // One browser profile, not a person or device. Only for reports sent under the notice about it.
  `alter table entries add column if not exists browser_id uuid`,
  // Which try to save this visit chose its photos. A late answer to an older try can't replace them.
  `alter table entries add column if not exists photo_attempt integer not null default 0`,
  `create table if not exists entry_edits (
    id bigserial primary key,
    entry_id bigint not null references entries(id) on delete cascade,
    edited_at timestamptz not null default now(),
    editor text not null,
    reason text not null,
    changes jsonb not null
  )`,
  `create index if not exists entry_edits_entry on entry_edits (entry_id, id)`,
  // The message that prompted a correction, when there was one.
  `alter table entry_edits add column if not exists feedback_id bigint references feedback(id) on delete set null`,
  `create index if not exists entries_ip_created on entries (ip_hash, created_at)`,
  `create table if not exists site_visits (
    id uuid primary key,
    opened_on date not null,
    qr boolean not null,
    started boolean not null,
    reports integer not null,
    test boolean not null
  )`,
  `create index if not exists site_visits_day on site_visits (opened_on)`,
  `alter table site_visits add column if not exists device text not null default 'unknown',
      add column if not exists os text not null default 'unknown',
      add column if not exists opened_at timestamptz,
      add column if not exists started_at timestamptz,
      add column if not exists saved_at timestamptz,
      add column if not exists last_event_at timestamptz,
      add column if not exists os_version text,
      add column if not exists device_vendor text,
      add column if not exists device_model text,
      add column if not exists browser text,
      add column if not exists browser_version text,
      add column if not exists user_agent text,
      add column if not exists country text,
      add column if not exists region text,
      add column if not exists city text,
      add column if not exists details jsonb`,
  // The key also serves lookups by visit. A separate index statement would lock
  // this table on every start, in the opposite order from an insert.
  `create table if not exists visit_actions (
    id bigserial not null,
    visit_id uuid not null references site_visits(id) on delete cascade,
    action text not null,
    happened_at timestamptz not null,
    primary key (visit_id, id)
  )`,
  ...MONITOR_SCHEMA,
  `create table if not exists organizer_sessions (
    digest text primary key,
    expires_at timestamptz not null
  )`,
  `create table if not exists organizer_attempts (
    ip_hash text primary key,
    started_at timestamptz not null,
    attempts integer not null
  )`,
  // How much of each limit is used. See lib/limits.ts.
  `create table if not exists limit_usage (
    key text primary key,
    started_at timestamptz not null,
    used bigint not null
  )`,
  `alter table entries add column if not exists excluded boolean not null default false,
      add column if not exists count_approved boolean not null default false`,
  // The next save includes reports still in their Undo window. A VOLATILE function
  // sees a fresh snapshot after the previous save releases its transaction lock.
  `create or replace function next_report_milestone() returns bigint
    language plpgsql volatile as $$
    declare n bigint;
    begin
      perform pg_advisory_xact_lock(782338, 2);
      select count(*) + 1 into n from entries
        where not excluded and strpos(coalesce(notes, ''), '${TEST_VISIT_MARKER}') = 0;
      return case when n % 100 = 0 then n end;
    end $$`,
  // Organizer labels are independent of permanent keys and public visibility.
  // Label in finalization order so an earlier pending save cannot shift a
  // number already emailed. Apply filters only after numbering all reports.
  `create or replace function test_report_letters(n bigint) returns text
    language plpgsql immutable strict as $$
    declare letters text := '';
    begin
      while n > 0 loop
        n := n - 1;
        letters := chr(65 + (n % 26)::int) || letters;
        n := n / 26;
      end loop;
      return letters;
    end $$`,
  `create or replace view report_labels as
    select id, case when test then test_report_letters(ordinal) else ordinal::text end as label
    from (
      select id, test, row_number() over (partition by test order by finalized, id) as ordinal
      from (select id, coalesce(undo_until, created_at) as finalized, strpos(coalesce(notes, ''), '${TEST_VISIT_MARKER}') > 0 as test
        from entries where ${ENTRY_IS_FINAL}) classified
    ) numbered`,
  // The weather at the park for each hour, matched to visits by time when a report is read. Nothing about visitors.
  `create table if not exists park_weather (
    hour timestamptz primary key,
    temperature_c double precision,
    cloud_percent double precision,
    wind_from double precision,
    wind_ms double precision,
    gust_ms double precision,
    rain_mm double precision,
    fetched_at timestamptz not null default now()
  )`,
  `create table if not exists entry_photos (
    entry_id bigint not null references entries(id) on delete cascade,
    position smallint not null,
    jpeg bytea not null,
    public_id uuid unique,
    thumbnail bytea,
    primary key (entry_id, position)
  )`,
  // Which button added the photo, and the date and time on the camera's own clock, so no time zone.
  // Only for photos sent under the notice about them.
  `alter table entry_photos add column if not exists source text,
      add column if not exists taken_at timestamp`,
  // Keep the first stored pair private when an organizer replaces the public copies.
  // Even older public handlers can only read jpeg and thumbnail.
  `alter table entry_photos add column if not exists original_jpeg bytea,
      add column if not exists original_thumbnail bytea`,
  `alter table entry_photos add column if not exists photo_reviewed_at timestamptz,
      add column if not exists blur_circles jsonb not null default '[]'`,
];

async function connect(): Promise<Query> {
  const url = process.env.DATABASE_URL;
  let q: Query;
  if (url) {
    const { default: postgres } = await import("postgres");
    const sql = postgres(url, {
      max: 5, prepare: false, idle_timeout: 20,
      onnotice: false,
      // Vercel's pooled URL uses sslmode=require. Also verify the Neon certificate and hostname.
      ssl: process.env.VERCEL ? "verify-full" : undefined,
    });
    // Even an unchanged setup needs locks that wait for open queries, so skip a version already applied.
    const version = createHash("sha256").update(SCHEMA.join(";")).digest("hex");
    const applied = await sql`select 1 from schema_versions where version = ${version}`
      .catch(() => []); // The first start has no such table. The setup below reports any other failure.
    // IF NOT EXISTS can still race on PostgreSQL's catalogs when two functions
    // start together. Hold a transaction-scoped lock on one pooled connection.
    if (!applied.length) await sql.begin(async tx => {
      await tx.unsafe("select pg_advisory_xact_lock(782338, 1)");
      // Only static schema statements belong in this batch.
      await tx.unsafe(SCHEMA.join(";\n")).simple();
      await tx`insert into schema_versions (version) values (${version}) on conflict do nothing`;
    });
    q = async (text, params = []) =>
      (await sql.unsafe(text, params as never[])) as unknown as Row[];
  } else {
    if (process.env.VERCEL) throw new Error("Configure DATABASE_URL for Vercel.");
    const { PGlite } = await import("@electric-sql/pglite");
    const { mkdirSync } = await import("node:fs");
    const dir = process.env.PGLITE_DIR ?? "./.data/pglite";
    mkdirSync(dir, { recursive: true });
    const db = new PGlite(dir);
    g.__bayfrontLocalDb = db;
    q = async (text, params = []) => (await db.query<Row>(text, params)).rows;
    for (const stmt of SCHEMA) await q(stmt);
  }
  return q;
}

const g = globalThis as unknown as {
  __bayfrontDb?: Promise<Query>;
  // The tests close the local database, which otherwise holds its process open for ten seconds.
  __bayfrontLocalDb?: { close(): Promise<void> };
};

export function db(): Promise<Query> {
  if (!g.__bayfrontDb) {
    g.__bayfrontDb = connect().catch((err) => {
      g.__bayfrontDb = undefined;
      throw err;
    });
  }
  return g.__bayfrontDb;
}
