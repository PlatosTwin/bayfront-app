import type { Metadata, Viewport } from "next";
import { SITE_URL } from "@/lib/park";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Bayfront Park Count",
  description: "A neighbor-run count of who uses Bayfront Park in Mill Valley.",
  // iPhones turn dates, places and phone numbers into links. If that happens before React
  // starts, React finds a page it didn't write and reports an error.
  formatDetection: { telephone: false, date: false, address: false, email: false },
  // Each page's title and description carry over to its link preview.
  openGraph: { type: "website", siteName: "Bayfront Park Count", locale: "en_US" },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#d9e8ed",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // An early tap marks the page before React starts. See lib/focus-ring.ts.
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
