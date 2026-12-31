// The version of "What we store" (app/what-we-store.tsx) that this page shows. The form sends it
// with each report. A page opened before the notice changed keeps the earlier promise.
// Raise it when the notice changes what people were told.
//
// 2: a report gets a browser ID. Reports sent without a version never do.
// 3: each photo keeps the date it was taken and the button that added it.
// 4: an error in a page's code gets a label for where the error came from.
// 5: explain how to make a visit's photos private and how long public links may work.
export const STORAGE_NOTICE = 5;

// Whether the page that sent a report showed at least this version.
export const toldAbout = (version: number, notice: unknown) => Number.isInteger(notice) && (notice as number) >= version;
