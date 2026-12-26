// The version of "What we store" (app/what-we-store.tsx) that this page shows. The form sends it
// with each report, so a page opened before the notice changed keeps the earlier promise.
// Raise it when the notice changes what people were told. Never apply looser rules to older versions.
//
// 2: a report's IP hash is kept for two years. Reports without a version keep it for 30 days.
export const STORAGE_NOTICE = 2;
