import type { Metadata } from "next";

export const metadata: Metadata = { title: "Printable sign · Bayfront Park Count" };

export default function PosterLayout({ children }: LayoutProps<"/poster">) {
  return children;
}
