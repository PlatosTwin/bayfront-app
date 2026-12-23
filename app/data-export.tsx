import { useEffect, useState } from "react";
import { Icon } from "./icons";

function CurlExample({ format, query, range }: { format: string; query: string; range: string }) {
  const [status, setStatus] = useState("");
  const path = `/api/days?${query}`;
  const command = `curl -fsS '${location.origin}${path}'`;

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setStatus("Copied");
    } catch {
      setStatus("Select the command to copy it manually.");
    }
  }

  return (
    <div className="curl-example">
      <div>
        <a href={path}>{format}</a> · {range}
        <span role="status">{status}</span>
        <button type="button" onClick={copy} aria-label={`Copy ${format} curl command`}>Copy</button>
      </div>
      <code>{command}</code>
    </div>
  );
}

export default function DataExport() {
  return (
    <details className="card data-export">
      <summary>
        <Icon name="download" /> Data export
        <span>CSV &amp; API</span><Icon name="down" />
      </summary>
      <div className="export-download">
        <p>All dates, one row per public report. The ZIP includes a CSV and a README.</p>
        <a className="btn primary" href="/api/days?format=zip" download>
          <Icon name="download" size={17} /> Export CSV (.zip)
        </a>
      </div>
      <div className="export-api">
        <h2>Public API</h2>
        <a href="/AGENTS.md" target="_blank" rel="noopener noreferrer">
          API &amp; agent guide <span className="sr-only">(opens in a new tab)</span><Icon name="external" size={15} />
        </a>
      </div>
      <p>Run either curl command in a terminal. No API key required.</p>
      <CurlExample format="CSV" query="format=csv" range="All dates" />
      <CurlExample format="JSON" query="days=30" range="Last 30 days (choose 1–365)" />
      <p className="export-note">Times are Pacific. Today’s counts stay hidden until midnight. Coordinates and contact details stay private.</p>
    </details>
  );
}
