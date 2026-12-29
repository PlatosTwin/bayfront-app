// Codes are the full payload. Never include exceptions, paths, or user input.
export const DIAGNOSTICS = {
  // Only pages opened before December 29, 2026 send this one. They didn't say where an error came from.
  javascript: { label: "Error in the page’s code", group: "Browser", source: "client" },
  javascript_start: { label: "Error while the page was starting", group: "Browser", source: "client" },
  javascript_later: { label: "Error in the page’s code after it started", group: "Browser", source: "client" },
  javascript_outside: { label: "Error in code from outside this site", group: "Browser", source: "client" },
  unhandled_rejection: { label: "Background error in the page’s code", group: "Browser", source: "client" },
  past_days_load: { label: "Past Days failed to load", group: "Browser", source: "client" },
  coverage_load: { label: "Coverage failed to load", group: "Browser", source: "client" },
  location_blocked: { label: "Location permission denied", group: "Location", source: "client" },
  location_timeout: { label: "Location timed out", group: "Location", source: "client" },
  location_unavailable: { label: "Device couldn’t find its location", group: "Location", source: "client" },
  location_unsupported: { label: "Browser can’t share a location", group: "Location", source: "client" },
  photo_processing: { label: "Photo preparation failed", group: "Photos", source: "client" },
  photo_load: { label: "Photo failed to load", group: "Photos", source: "client" },
  upload_network: { label: "Photo upload interrupted", group: "Photos", source: "client" },
  upload_rejected: { label: "Invalid photo upload", group: "Photos", source: "server" },
  upload_size: { label: "Upload too large", group: "Photos", source: "server" },
  report_network: { label: "Count request interrupted", group: "Submissions", source: "client" },
  feedback_network: { label: "Feedback request interrupted", group: "Submissions", source: "client" },
  photo_storage: { label: "Daily photo storage limit reached", group: "Photos", source: "server" },
  report_rejected: { label: "Count refused: details missing or not allowed", group: "Submissions", source: "server" },
  feedback_rejected: { label: "Feedback refused: details missing or not allowed", group: "Submissions", source: "server" },
  report_limit: { label: "Count submission limit reached", group: "Submissions", source: "server" },
  feedback_limit: { label: "Feedback limit reached", group: "Submissions", source: "server" },
  activity_limit: { label: "Activity limit reached", group: "Submissions", source: "server" },
  signin_limit: { label: "Sign-in limit reached", group: "Submissions", source: "server" },
  alert_limit: { label: "Email alerts paused", group: "Submissions", source: "server" },
  bot_report: { label: "Count blocked by BotID", group: "Bots", source: "server" },
  bot_feedback: { label: "Feedback blocked by BotID", group: "Bots", source: "server" },
  bot_signin: { label: "Sign-in blocked by BotID", group: "Bots", source: "server" },
  bot_activity: { label: "Site activity blocked by BotID", group: "Bots", source: "server" },
  bot_diagnostics: { label: "Problem report blocked by BotID", group: "Bots", source: "server" },
  verification: { label: "Bot check unavailable", group: "Server", source: "server" },
  report_error: { label: "Count submission failed", group: "Server", source: "server" },
  feedback_error: { label: "Feedback submission failed", group: "Server", source: "server" },
  alert_failed: { label: "Email alert failed", group: "Server", source: "server" },
  weather_error: { label: "Weather readings unavailable", group: "Server", source: "server" },
  server_error: { label: "Unexpected server error", group: "Server", source: "server" },
} as const;

export type DiagnosticCode = keyof typeof DIAGNOSTICS;
export type ClientCode = {
  [K in DiagnosticCode]: typeof DIAGNOSTICS[K]["source"] extends "client" ? K : never
}[DiagnosticCode];

export function isClientCode(code: unknown): code is ClientCode {
  return typeof code === "string" && Object.hasOwn(DIAGNOSTICS, code)
    && DIAGNOSTICS[code as DiagnosticCode].source === "client";
}

export type HealthRow = {
  day: string;
  code: DiagnosticCode;
  browser: string;
  os: string;
  count: number;
  first: string;
  last: string;
};
