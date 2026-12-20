import type { Metadata } from "next";
import Organizer from "./organizer";
import "./admin.css";

export const metadata: Metadata = {
  title: "Organizers · Bayfront Park Count",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <Organizer />;
}
