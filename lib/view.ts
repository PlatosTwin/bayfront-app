export type View = "log" | "coverage" | "past";

// The hash selects the view. Anything else, including #qr, opens the form.
export function currentView(hash = location.hash): View {
  return hash === "#past" ? "past" : hash === "#coverage" ? "coverage" : "log";
}
