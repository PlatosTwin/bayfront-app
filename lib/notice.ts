// The version of "What we store" (app/what-we-store.tsx) that this page shows. The form sends it
// with each report. A page opened before the notice changed keeps the earlier promise.
// Raise it when the notice changes what people were told.
//
// 2: a report gets a browser ID. Reports sent without a version never do.
export const STORAGE_NOTICE = 2;
