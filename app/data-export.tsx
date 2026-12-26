import { Icon } from "./icons";
import { useCopy } from "./use-copy";

function CurlExample({ format, query, range }: { format: string; query: string; range: string }) {
  const path = `/api/days?${query}`;
  const command = `curl -fsS '${location.origin}${path}'`;

  const { status, copy } = useCopy(command, "Select the command to copy it manually.");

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
        <p>The ZIP file has a spreadsheet (CSV) with one row for each public report from every date, and a guide to the columns.</p>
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
      <p>To download the data with a script, run either command in a terminal. You don’t need an API key.</p>
      <CurlExample format="CSV" query="format=csv" range="All dates" />
      <CurlExample format="JSON" query="days=30" range="Last 30 days (choose 1–365)" />
      <p className="export-note">Times are Pacific. Today’s counts stay hidden until midnight. The data leaves out exact locations, contact details and notes.</p>
    </details>
  );
}
