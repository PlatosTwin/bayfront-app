// The columns organizers can sort reports by. Admin's headings, its sort menu and the server share this list.
// `down` and `up` say what comes first, and `first` is the direction a first click gives.
export const SORT_COLUMNS = {
  report: { label: "Report", by: "report number", down: "highest first", up: "lowest first", first: "desc" },
  date: { label: "Date", by: "visit date", down: "newest first", up: "oldest first", first: "desc" },
  time: { label: "Time", by: "time of day", down: "latest first", up: "earliest first", first: "asc" },
  people: { label: "People", by: "people", down: "most first", up: "fewest first", first: "desc" },
  withDogs: { label: "With dogs", by: "people with dogs", down: "most first", up: "fewest first", first: "desc" },
  dogs: { label: "Dogs", by: "dogs", down: "most first", up: "fewest first", first: "desc" },
  name: { label: "Name and notes", by: "name, then notes", down: "Z to A", up: "A to Z", first: "asc" },
  photos: { label: "Photos", by: "photos", down: "most first", up: "fewest first", first: "desc" },
  status: { label: "Status", by: "status", down: "needs a look first", up: "needs a look last", first: "desc" },
} as const;
export type SortColumn = keyof typeof SORT_COLUMNS;
export type ReportSort = { column: SortColumn; direction: "asc" | "desc" };

// Names used before the headings could sort. A tab that was already open still sends them.
const older: Record<string, string> = {
  newest: "date-desc", oldest: "date-asc", submitted: "report-desc", people: "people-desc", dogs: "dogs-desc",
};

// Reads a value such as "dogs-desc". Returns null for anything else.
export function parseSort(value: string | null | undefined): ReportSort | null {
  const text = value || "date-desc";
  const [column, direction, ...rest] = (Object.hasOwn(older, text) ? older[text] : text).split("-");
  return Object.hasOwn(SORT_COLUMNS, column) && (direction === "asc" || direction === "desc") && !rest.length
    ? { column: column as SortColumn, direction } : null;
}

export const sortValue = ({ column, direction }: ReportSort) => `${column}-${direction}`;
export const sortOrder = ({ column, direction }: ReportSort) => SORT_COLUMNS[column][direction === "desc" ? "down" : "up"];

// The order a click on a heading gives: the other direction if the list is already sorted by it.
export const nextSort = (current: ReportSort, column: SortColumn): ReportSort => ({
  column, direction: current.column !== column ? SORT_COLUMNS[column].first : current.direction === "desc" ? "asc" : "desc",
});
