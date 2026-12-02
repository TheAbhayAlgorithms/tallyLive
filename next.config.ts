import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ["pino"],
  ...(process.env.DOCKER_STANDALONE === "1" ? { output: "standalone" as const } : {}),
};

export default nextConfig;
