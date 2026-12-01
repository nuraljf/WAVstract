import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // Pin the workspace root to this app. A stray lockfile in the home directory
  // (C:\Users\skybo\package-lock.json) otherwise gets inferred as the root,
  // which misdirects Turbopack's file tracing.
  turbopack: {
    root: path.resolve(__dirname),
  },
};

export default nextConfig;
