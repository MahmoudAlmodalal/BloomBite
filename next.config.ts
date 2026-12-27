import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Freeze preview access in the artifact, including server-side routes.
  env: {
    NEXT_PUBLIC_BB_QA_PREVIEWS: process.env.NEXT_PUBLIC_BB_QA_PREVIEWS === "1" ? "1" : "0",
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
