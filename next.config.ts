import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pure static site: `next build` writes ./out, which any static host can serve.
  output: "export",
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
