import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Bayfront Park Count",
    short_name: "Park Count",
    description: "Count people and dogs at Bayfront Park in Mill Valley.",
    start_url: "/",
    display: "standalone",
    background_color: "#f5f4ee",
    theme_color: "#d9e8ed",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      // The paw fits inside the circle Android may crop to.
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
