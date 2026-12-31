import { parseRef, type RecordKind } from "@/lib/record-ref";

export const views = { overview: "Overview", reports: "Reports", photos: "Photos", coverage: "Coverage", quality: "Data quality",
  activity: "Activity", feedback: "Feedback", health: "System health" };
export type View = keyof typeof views;

// What the dashboard is showing. Everything the server needs to load it, plus a few
// details that stay in the browser: `back` names the section that opened a record,
// `feedback` is the message that led to a report, and `opened` is the row to reopen.
export type Target = {
  view: View; page?: number; id?: string; search?: string;
  reportType?: string; reportFlag?: string; has?: string; location?: string; from?: string; to?: string; sort?: string;
  status?: string; category?: string; queue?: string;
  back?: View; feedback?: string; opened?: string;
};
export type Open = (kind: RecordKind, id: string, feedback?: string) => void;
// Tabs, pages and records add a step for the browser's Back button. Filters update the current step.
export type Load = (target: Target, options?: { keep?: boolean; history?: "push" | "replace" | "none" }) => void;

const local = ["back", "feedback", "opened", "search"];

// The search can hold a name or an email address, so it goes in a header.
export function adminRequest(target: Target) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(target)) {
    if (value !== undefined && value !== "" && !local.includes(key)) params.set(key, String(value));
  }
  return { params, headers: { "x-search": encodeURIComponent(target.search ?? "") } };
}

function address({ view, id }: Target) {
  if (id) return `/admin?${view === "feedback" ? "feedback" : "report"}=${id}`;
  return view === "overview" ? "/admin" : `/admin?view=${view}`;
}

type Step = { target: Target; scroll?: number };

export const currentStep = () => (window.history.state?.admin ?? null) as Step | null;

export function writeStep(method: "push" | "replace", target: Target, scroll?: number) {
  const state = { ...(method === "replace" && window.history.state), admin: { target, scroll } satisfies Step };
  window.history[method === "push" ? "pushState" : "replaceState"](state, "", address(target));
}

// Alert emails link to one record, such as /admin?report=42.
export function linkedTarget(): Target {
  if (typeof window === "undefined") return { view: "overview" };
  const params = new URLSearchParams(window.location.search);
  for (const kind of ["report", "feedback"] as const) {
    const ref = parseRef(params.get(kind) ?? "", kind === "report" ? "Report" : "Feedback");
    if (ref) return { view: kind === "report" ? "reports" : "feedback", id: ref.id };
  }
  const view = params.get("view") ?? "";
  return { view: Object.hasOwn(views, view) ? view as View : "overview" };
}
