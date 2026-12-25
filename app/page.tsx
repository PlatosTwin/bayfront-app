import ParkApp from "./park-app";

const markTab = `(() => {
  const tab = /^#(coverage|past)$/.test(location.hash) && document.querySelector('.tabs a[href="' + location.hash + '"]');
  if (!tab) return;
  document.querySelector(".tabs [aria-current]")?.removeAttribute("aria-current");
  tab.setAttribute("aria-current", "page");
})()`;

export default function Home() {
  const buildVersion = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "local";
  return (
    <>
      <link rel="help" type="text/markdown" href="/AGENTS.md" title="Public API and agent guide" />
      <link rel="alternate" type="application/json" href="/api/days" title="Recent public reports" />
      <link rel="alternate" type="text/csv" href="/api/days?format=csv" title="All public reports" />
      {/* Ask for coverage while the scripts download, so its card is ready sooner. */}
      <link rel="preload" as="fetch" href="/api/coverage" crossOrigin="anonymous" />
      <ParkApp buildVersion={buildVersion} />
      {/* The hash never reaches the server. Mark the right tab before the first draw. */}
      <script dangerouslySetInnerHTML={{ __html: markTab }} />
    </>
  );
}
