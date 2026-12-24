import ParkApp from "./park-app";

export default function Home() {
  const buildVersion = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || "local";
  return (
    <>
      <link rel="help" type="text/markdown" href="/AGENTS.md" title="Public API and agent guide" />
      <link rel="alternate" type="application/json" href="/api/days" title="Recent public reports" />
      <link rel="alternate" type="text/csv" href="/api/days?format=csv" title="All public reports" />
      <ParkApp buildVersion={buildVersion} />
    </>
  );
}
