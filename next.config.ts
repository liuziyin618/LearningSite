import type { NextConfig } from "next";
import { networkInterfaces } from "node:os";
const config: NextConfig = {
  allowedDevOrigins: Object.values(networkInterfaces()).flatMap(addresses => addresses ?? []).filter(address => address.family === "IPv4").map(address => address.address),
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  devIndicators: false,
  output: "standalone",
  outputFileTracingIncludes: { "/*": ["./data/*.json"] },
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "same-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }
    ] }];
  }
};
export default config;
