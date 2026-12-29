import type { MetadataRoute } from "next";

// Web app manifest — lets "Add to Home Screen" on Android/Chrome use the
// WAVstract W mark at full quality (maskable-safe variant included) and opens
// the studio standalone without browser chrome.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "WAVstract",
    short_name: "WAVstract",
    description: "Extract audio from any video — slow it down or speed it up, pitch and all.",
    start_url: "/",
    display: "standalone",
    background_color: "#111113",
    theme_color: "#111113",
    icons: [
      { src: "/icons/wavstract-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/wavstract-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/wavstract-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
