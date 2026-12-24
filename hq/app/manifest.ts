import type { MetadataRoute } from "next";

// Lets staff install HQ from Safari ("Add to Home Screen") or Chrome ("Install app").
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "cap'S,hit HQ",
    short_name: "HQ",
    description: "cap'S,hit team app: cashier, stock, online orders and money.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#070707",
    theme_color: "#070707",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Cashier", url: "/cashier", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Online orders", url: "/preorders", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
