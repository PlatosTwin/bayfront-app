import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // PGlite ships WebAssembly and data files; load it from node_modules at run time.
  serverExternalPackages: ["@electric-sql/pglite"],
  // Lets the same app run as a small Docker image on Fly.io if needed.
  output: process.env.STANDALONE ? "standalone" : undefined,
};

export default nextConfig;
