// Organizers cite records as "Report #42" or "Feedback #17".
export type RecordKind = "Report" | "Feedback";

// Accepts a copied ID, with or without the "#". A bare number needs a known kind.
export function parseRef(text: string, fallback?: RecordKind) {
  const match = /^\s*(report|feedback)?\s*#?\s*([1-9]\d{0,17})\s*$/i.exec(text);
  if (!match) return null;
  const word = match[1]?.toLowerCase();
  const kind = word === "report" ? "Report" : word === "feedback" ? "Feedback" : fallback;
  return kind ? { kind, id: match[2] } : null;
}
