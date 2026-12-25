import type { NextConfig } from "next";

// Scripts load only from this site, including Vercel's bot check. Next.js needs its inline scripts.
const scripts = ["script-src 'self' 'unsafe-inline'",
  process.env.NODE_ENV === "development" && "'unsafe-eval'",
  // The comment toolbar on preview deployments.
  process.env.VERCEL_ENV === "preview" && "https://vercel.live"].filter(Boolean).join(" ");

const nextConfig: NextConfig = {
  // A local production build has no Vercel challenge service.
  env: { NEXT_PUBLIC_BOT_CHECKS: process.env.VERCEL ? "1" : "0" },
  cacheComponents: true,
  partialPrefetching: true,
  // Photos are served at their final size. Keep private photos out of the image optimizer cache.
  images: { unoptimized: true },
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: scripts + "; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'; img-src 'self' blob: data:" },
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=()" },
      ],
    }, {
      source: "/api/:path*",
      headers: [{ key: "Cross-Origin-Resource-Policy", value: "same-origin" }],
    }];
  },
  // PGlite ships WebAssembly and data files; load it from node_modules at run time.
  serverExternalPackages: ["@electric-sql/pglite"],
  // Lets the same app run as a small Docker image on Fly.io if needed.
  output: process.env.STANDALONE ? "standalone" : undefined,
};

export default nextConfig;
