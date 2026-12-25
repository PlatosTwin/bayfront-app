import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bayfront Park Count",
  description: "A neighbor-run count of who uses Bayfront Park in Mill Valley.",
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
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
