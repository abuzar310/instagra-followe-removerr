import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The scripts run as separate programs, so the build doesn't need to pack them.
  outputFileTracingExcludes: {
    "/api/**": ["scripts/**", ".ifr-data/**", "tests/**"],
  },
};

export default nextConfig;
