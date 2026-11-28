import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Pure static site: `next build` writes ./out, which any static host can serve.
  output: "export",
  // Set NEXT_PUBLIC_BASE_PATH=/sub/folder to host below a domain root.
  basePath: process.env.NEXT_PUBLIC_BASE_PATH ?? "",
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
