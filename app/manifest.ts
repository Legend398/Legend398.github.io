import type { MetadataRoute } from "next";
import { profile } from "@/lib/portfolio";

export const dynamic = "force-static";

/** --night in globals.css. */
const night = "#0b1628";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${profile.name}, founder of DVIndex`,
    short_name: "Himanshu",
    description: profile.intro,
    start_url: "/",
    display: "standalone",
    background_color: night,
    theme_color: night,
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
