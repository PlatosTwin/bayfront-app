export const MONITOR_SCHEMA = [
  `create table if not exists diagnostic_totals (
    day date not null,
    code text not null,
    browser text not null,
    os text not null,
    occurrences integer not null default 1,
    first_seen timestamptz not null default now(),
    last_seen timestamptz not null default now(),
    primary key (day, code, browser, os)
  )`,
  `create index if not exists diagnostic_recent on diagnostic_totals (last_seen)`,
];
