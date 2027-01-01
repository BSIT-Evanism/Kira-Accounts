import { varlockNextConfigPlugin } from "@varlock/nextjs-integration/plugin";
import type { NextConfig } from "next";

const withVarlock = varlockNextConfigPlugin();

const serverInternalUrl = (
  process.env.SERVER_INTERNAL_URL || "http://127.0.0.1:3002"
).replace(/\/+$/, "");

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Referrer-Policy",
    value: "no-referrer",
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Robots-Tag",
    value: "noindex, nofollow",
  },
];

const nextConfig: NextConfig = {
  headers() {
    return [
      {
        headers: securityHeaders,
        source: "/(.*)",
      },
    ];
  },
  images: {
    dangerouslyAllowLocalIP: process.env.NODE_ENV === "development",
    formats: ["image/avif", "image/webp"],
    unoptimized: true,
  },
  rewrites() {
    return [
      { destination: `${serverInternalUrl}/healthz`, source: "/healthz" },
      {
        destination: `${serverInternalUrl}/.well-known/:path*`,
        source: "/.well-known/:path*",
      },
      {
        destination: `${serverInternalUrl}/api/:path*`,
        source: "/api/:path*",
      },
    ];
  },
  typedRoutes: true,
};

export default withVarlock(nextConfig);
