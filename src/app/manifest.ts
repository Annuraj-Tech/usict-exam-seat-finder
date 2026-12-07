import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "USICT Exam Seat Finder",
    short_name: "USICT Seats",
    description:
      "Official GGSIPU / USICT exam hall, row, and desk locator.",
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
