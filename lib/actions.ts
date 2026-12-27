// The only actions a visit can record. A name is the full payload. Never add
// typed text, counts, dates, times, or photos.
export const ACTIONS = {
  past_open: "Opened Past Days",
  coverage_open: "Opened today’s coverage",
  log_open: "Returned to Log a visit",
  chart_people: "Showed people in the chart",
  chart_people_with_dogs: "Showed people with dogs in the chart",
  chart_dogs: "Showed dogs in the chart",
  chart_day: "Selected a day in the chart",
  chart_clear: "Returned to all days",
  day_toggle: "Expanded or collapsed a day",
  all_days_toggle: "Expanded or collapsed all days",
  shared_photo_open: "Opened a shared photo",
  past_retry: "Retried loading Past Days",
  date_change: "Changed the visit date",
  start_open: "Opened the From time",
  end_open: "Opened the To time",
  time_now: "Tapped Now for a time",
  notes_open: "Opened visit notes",
  notes_close: "Closed visit notes",
  notes_written: "Wrote visit notes",
  contact_open: "Opened contact and location",
  contact_close: "Closed contact and location",
  camera_open: "Tapped Take photo",
  library_open: "Tapped Add photos",
  photo_taken: "Attached a photo from the camera",
  photos_chosen: "Attached photos from the library",
  photo_unreadable: "Photo could not be added",
  photo_limit: "Chose too many photos",
  draft_photo_open: "Previewed an attached photo",
  photo_removed: "Removed a photo",
  photos_public: "Made photos public",
  photos_private: "Made photos private",
  location_on: "Turned on location",
  location_remembered: "Location turned on from the last visit",
  location_retry: "Tried location again",
  location_canceled: "Canceled the location request",
  location_off: "Removed the attached location",
  location_shared: "Location attached",
  location_blocked: "Location failed: access blocked",
  location_timeout: "Location failed: timed out",
  location_unavailable: "Location failed: device couldn’t find it",
  location_unsupported: "Location failed: browser can’t share it",
  details_forgotten: "Cleared saved contact details",
  save_invalid: "Save stopped by a form error",
  save_failed: "Save failed",
  visit_again: "Started another visit",
  feedback_open: "Opened feedback",
  feedback_sent: "Sent feedback",
  feedback_failed: "Feedback failed to send",
  park_link: "Followed the dog park link",
  github_link: "Followed the GitHub link",
  admin_link: "Opened Admin",
} as const;

export type Action = keyof typeof ACTIONS;
export const isAction = (value: unknown): value is Action =>
  typeof value === "string" && Object.hasOwn(ACTIONS, value);

// lib/browser-visit.ts sends a batch before it grows past this size.
export const ACTION_BATCH = 20;
export type ActionRow = { day: string; action: Action; visits: number; times: number };
