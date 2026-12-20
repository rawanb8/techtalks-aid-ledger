import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.AIDLEDGER_UI_TEST_DIST_DIR ?? ".next",
  experimental: {
    agentFeedback: true,
  },

  cacheComponents: true,
  partialPrefetching: true,

  async redirects() {
    return [{ source: "/", destination: "/dashboard", permanent: false }];
  },

  turbopack: {
    root: process.cwd(),

    rules: {
      "*.css": {
        condition: { not: { path: /\.module\.css$/ } },
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
