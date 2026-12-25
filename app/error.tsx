"use client";

import { useEffect } from "react";
import { reportClientIssue } from "@/lib/client-errors";
import { Icon } from "./icons";
import ParkHeader from "./park-header";

export default function ErrorPage() {
  // React handles this error, so the window listener never sees it.
  useEffect(() => reportClientIssue("javascript"), []);

  // Full page loads also recover from a failed download or an outdated build.
  return (
    <>
      <ParkHeader />
      <main className="shell">
        <section className="card message">
          <div className="badge"><Icon name="message" size={28} /></div>
          <h2><span role="alert">Something went wrong</span></h2>
          <p>Reload the page to try again.</p>
          <button type="button" className="btn primary" onClick={() => location.reload()}>Reload page</button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a client-side link would keep this error */}
          <a className="btn" href="/">Log a visit</a>
        </section>
      </main>
    </>
  );
}
