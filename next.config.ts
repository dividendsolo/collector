import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  output: "standalone",
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  distDir: process.env.COLLECTOR_DIST_DIR || ".next",
  typescript: process.env.COLLECTOR_DIST_DIR ? { tsconfigPath: "tsconfig.rebuild.json" } : undefined,
};

export default nextConfig;
