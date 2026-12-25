// Format checks shared by the forms, saved drafts and API routes.
const matches = (pattern: RegExp) => (value: unknown): value is string =>
  typeof value === "string" && pattern.test(value);

export const isEmail = matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
export const isRecordId = matches(/^[1-9]\d{0,17}$/);
export const isTime = matches(/^([01]\d|2[0-3]):[0-5]\d$/);
export const isUuid = matches(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);

const looksLikeDate = matches(/^\d{4}-\d{2}-\d{2}$/);
/** A real calendar date as YYYY-MM-DD. Rejects dates such as February 30. */
export const isDate = (value: unknown): value is string => looksLikeDate(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);
