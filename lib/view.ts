export type View = "log" | "coverage" | "past";

// The hash selects the view. Anything else, including #qr, opens the form.
export function currentView(): View {
  return location.hash === "#past" ? "past" : location.hash === "#coverage" ? "coverage" : "log";
}
