import "server-only";
import { COUNT_IS_HELD, FINAL_ENTRIES, IS_TEST_VISIT, OLDER_PHOTO, POSSIBLE_TYPO, REVIEW_FLAGS, SAME_BROWSER, SAME_TIME_DOGS, WITHIN_PARK, type Query } from "./db";
import { metersToBoundary } from "./boundary";
import { INBOX_CATEGORIES, TEST_VISIT_MARKER } from "./park";
import { parseRef, reportLabel } from "./record-ref";
import { conditionsFor, visitOf } from "./weather";
import { isDate, isRecordId } from "./validate";
import type { ReportSort } from "./report-sort";

// The filters behind the Reports and Feedback lists. Exports use the same ones,
// so a filtered download always matches the list on screen.
type Filter = { where: string; values: unknown[] };

const MAX_SEARCH = 200;

// Searches can hold a name or an email address, so they travel in a header.
// Addresses end up in server logs and browser history.
export function searchText(req: Request) {
  try {
    const text = decodeURIComponent(req.headers.get("x-search") ?? "").trim();
    return text.length > MAX_SEARCH || text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

const reportTypes = ["all", "public", "test"];
const organizerFlags: Record<string, string> = {
  all: "true", flagged: "quality_flagged", unflagged: "not quality_flagged",
  excluded: "excluded", held: `${COUNT_IS_HELD} and not (${IS_TEST_VISIT})`,
  automatic: `cardinality(${REVIEW_FLAGS}) > 0`,
  outside_park: `not ${WITHIN_PARK}`, odd_hour: "'odd_hour' = any(flags)", large_count: "'large_count' = any(flags)",
  possible_typo: POSSIBLE_TYPO, older_photo: OLDER_PHOTO,
};
const attachments: Record<string, string> = {
  all: "true",
  photos: "exists (select 1 from entry_photos where entry_id = entries.id)",
  notes: "coalesce(notes, '') <> ''",
  contact: "coalesce(name, email, phone, '') <> ''",
  edited: "revision > 0",
};
const locations: Record<string, string> = {
  all: "true", inside: WITHIN_PARK, outside: `not ${WITHIN_PARK}`, none: `${WITHIN_PARK} is null`,
};

// $1 is always the test marker, as IS_TEST_VISIT expects. Returns null for an unknown filter.
export function reportFilter(params: URLSearchParams, search: string | null): Filter | null {
  const id = params.get("id");
  if (id !== null) return isRecordId(id)
    ? { where: `from ${FINAL_ENTRIES} where $1::text is not null and entries.id = $2::bigint`, values: [TEST_VISIT_MARKER, id] } : null;
  const type = params.get("reportType") ?? "all";
  const flag = params.get("reportFlag") ?? "all";
  const has = params.get("has") ?? "all";
  const location = params.get("location") ?? "all";
  const from = params.get("from") || null, to = params.get("to") || null;
  if (search === null || !reportTypes.includes(type) || !Object.hasOwn(organizerFlags, flag) ||
    !Object.hasOwn(attachments, has) || !Object.hasOwn(locations, location) || (from && !isDate(from)) || (to && !isDate(to))) return null;
  const label = reportLabel(search);
  const exact = label && (/^(report|#)/i.test(search) || /^[A-Z]{1,2}$/.test(search));
  // Match a phone number however it was typed, but only when the search looks like one.
  const digits = /^[\d\s().+-]{4,}$/.test(search) ? search.replace(/\D/g, "") : "";
  return {
    where: `from ${FINAL_ENTRIES} where ($2::text = 'all' or (${IS_TEST_VISIT}) = ($2 = 'test'))
      and ($2 <> 'public' or not excluded)
      and ${organizerFlags[flag]} and ${attachments[has]} and ${locations[location]}
      and ($3::date is null or visit_date >= $3) and ($4::date is null or visit_date <= $4)
      and ($5::text = '' or (not $8::boolean and strpos(lower(concat_ws(' ', name, email, phone, notes)), lower($5)) > 0)
        or entries.id = (select id from report_labels where label = $6::text)
        or ($7::text <> '' and strpos(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), $7) > 0))`,
    values: [TEST_VISIT_MARKER, type, from, to, search, label, digits, !!exact],
  };
}

const statuses: Record<string, string> = {
  all: "not archived", unread: "not is_read and not archived", open: "not resolved and not archived",
  resolved: "resolved and not archived", archived: "archived",
};

export function feedbackFilter(params: URLSearchParams, search: string | null): Filter | null {
  // Opening one message by ID ignores the filters, so archived messages open too.
  const id = params.get("id");
  if (id !== null) return isRecordId(id) ? { where: "from feedback where id = $1::bigint", values: [id] } : null;
  const status = params.get("status") || "all";
  const category = params.get("category") || "";
  if (search === null || !Object.hasOwn(statuses, status) || (category && !INBOX_CATEGORIES.includes(category))) return null;
  const ref = parseRef(search, "Feedback");
  return {
    // An ID finds its message even when it is archived.
    where: `from feedback where ($1::text = '' or category = $1) and (${statuses[status]}
      and ($2::text = '' or strpos(lower(concat_ws(' ', message, email)), lower($2)) > 0)
      or feedback.id = $3::bigint${status === "all" ? "" : ` and ${statuses[status]}`})`,
    values: [category, search, ref?.kind === "Feedback" ? ref.id : null],
  };
}

// The labels in the Status column, starting with what an organizer should look at first.
// A report with several labels goes by the most pressing one.
const statusRank = (same: string) => `case when ${COUNT_IS_HELD} and not excluded and not (${IS_TEST_VISIT}) then 1
  when quality_flagged then 2 when ${POSSIBLE_TYPO} then 3 when 'large_count' = any(entries.flags) then 4
  when 'odd_hour' = any(entries.flags) then 5 when not ${WITHIN_PARK} then 6 when ${OLDER_PHOTO} then 7 when ${same} then 8
  when excluded then 9 when ${IS_TEST_VISIT} then 10 when revision > 0 then 11 when checked_at is not null then 12
  when ${WITHIN_PARK} then 13 end`;
const NAME = "nullif(btrim(name), '')", NOTES = "nullif(btrim(notes), '')";

// The SQL order for a list of reports. Each column sorts by its meaning, not its text. Empty cells
// come last in both directions, and equal reports go newest first. Data quality also passes its own
// tie-breakers and the test for a report with the same date, times and counts as another.
export function reportOrder({ column, direction }: ReportSort, { ties = ["entries.id"], same = "false" } = {}) {
  const other = direction === "desc" ? "asc" : "desc";
  const by = (dir: string, columns: string[]) => columns.map(name => `${name} ${dir}`).join(", ");
  const visit = ["visit_date", "start_time", ...ties];
  if (column === "date") return by(direction, visit);
  const first: Record<Exclude<ReportSort["column"], "date">, string> = {
    report: `(${IS_TEST_VISIT}), ${by(direction, ["coalesce(entries.undo_until, entries.created_at)", "entries.id"])}`,
    // Times are saved as 24-hour text such as 09:05, so their text order is their order in the day.
    time: by(direction, ["start_time", "end_time"]),
    people: by(direction, ["people"]),
    withDogs: by(direction, ["people_with_dogs"]),
    dogs: by(direction, ["dogs"]),
    // Named reports, then reports with only notes, then the rest.
    name: `${NAME} is null, ${by(direction, [`lower(${NAME})`])}, ${NOTES} is null, ${by(direction, [`lower(${NOTES})`])}`,
    photos: `nullif((select count(*) from entry_photos where entry_id = entries.id), 0) ${direction} nulls last`,
    // Rank 1 needs a look most, so "descending" runs from 1 up.
    status: `${statusRank(same)} ${other} nulls last`,
  };
  return `${first[column]}, ${by("desc", visit)}`;
}

export async function countRows(q: Query, { where, values }: Filter) {
  return Number((await q(`select count(*)::int as n ${where}`, values))[0].n);
}

// One report as Admin shows it. The order and page are the caller's own SQL, never a visitor's text.
export async function readReports(q: Query, { where, values }: Filter, order: string, limit: number, offset = 0, matching = new Map<string, string[]>()) {
  const n = values.length;
  const rows = await q(`select id::text, created_at, visit_date::text, start_time, end_time, people,
    people_with_dogs, dogs, notes, name, email, phone, ${REVIEW_FLAGS} as flags, ${SAME_TIME_DOGS} as same_time, quality_flagged,
    coalesce(ip_hash, user_agent, site_visit_id::text, browser_id::text) is not null as has_device_details,
    ${SAME_BROWSER} as same_browser,
    ${WITHIN_PARK} as within_park, lat, lng, excluded,
    (${COUNT_IS_HELD} and not (${IS_TEST_VISIT})) as held,
    (select count(*)::int from entry_photos where entry_id = entries.id) as photos,
    coalesce((select json_agg(json_build_object('source', source, 'taken_at', to_char(taken_at, 'YYYY-MM-DD"T"HH24:MI')) order by position)
      from entry_photos where entry_id = entries.id), '[]') as photo_details,
    case when ${IS_TEST_VISIT} then 0 else
      (select count(public_id)::int from entry_photos where entry_id = entries.id) end as shared,
    ${IS_TEST_VISIT} as is_test, revision, checked_by, checked_at,
    coalesce((select json_agg(json_build_object('at', edited_at, 'editor', editor, 'reason', reason,
      'changes', changes, 'feedback', feedback_id::text) order by entry_edits.id desc) from entry_edits where entry_id = entries.id), '[]') as edits
    ${where} order by ${order} limit $${n + 1} offset $${n + 2}`, [...values, limit, offset]);
  // Include labels for related links even when their targets are on another page.
  const links = rows.map(row => {
    const sameTime = row.same_time as { id: string } | null;
    const browser = row.same_browser as { ids: string[] };
    return [...browser.ids, ...(matching.get(String(row.id)) ?? []), ...(sameTime ? [sameTime.id] : [])];
  });
  const [labels, conditions] = await Promise.all([
    labelsFor(q, [...rows.map(row => String(row.id)), ...links.flat()]),
    conditionsFor(q, rows.map(visitOf)),
  ]);
  // Coordinates stay on the server. Admin shows only how far outside a report was.
  return rows.map(({ lat, lng, ...row }, i): Record<string, unknown> => ({
    ...row, label: labels[String(row.id)], related: Object.fromEntries(links[i].map(id => [id, labels[id]])),
    conditions: conditions[i], meters_outside: row.within_park === false ? Math.round(metersToBoundary(Number(lat), Number(lng))) : null,
  }));
}

export async function labelsFor(q: Query, ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  const labels = await q("select id::text, label from report_labels where id = any($1::bigint[])", [ids]);
  return Object.fromEntries(labels.map(row => [row.id, row.label]));
}

export async function reportsById(q: Query, matching: Map<string, string[]>) {
  const ids = [...matching.keys()];
  const rows = await readReports(q, {
    where: `from ${FINAL_ENTRIES} where $1::text is not null and entries.id = any($2::bigint[])`, values: [TEST_VISIT_MARKER, ids],
  }, "entries.id", ids.length, 0, matching);
  return ids.flatMap(id => rows.filter(row => row.id === id));
}
