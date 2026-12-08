import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "USICT Examination Seating Allocation System",
    short_name: "USICT Seats",
    description:
      "GGSIPU / USICT examination hall, row, and desk assignment locator.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#0f172a",
    icons: [
      {
        src: "/ipu-emblem.png",
        sizes: "192x192",
        type: "image/png",
      },
      {
        src: "/ipu-emblem.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
