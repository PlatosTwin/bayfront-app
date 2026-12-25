import type { Metadata } from "next";
import Link from "next/link";
import { Icon } from "./icons";
import ParkHeader from "./park-header";

export const metadata: Metadata = { title: "Page not found · Bayfront Park Count" };

export default function NotFound() {
  return (
    <>
      <ParkHeader />
      <main className="shell">
        <section className="card message">
          <div className="badge"><Icon name="paw" size={30} /></div>
          <h2>We couldn’t find that page</h2>
          <p>The link may be old or mistyped.</p>
          <Link className="btn primary" href="/" prefetch={false}>Log a visit</Link>
        </section>
      </main>
    </>
  );
}
