// next.config.ts
// The app is a static export (out/) served by a Cloudflare Worker, which also
// answers /api/*. Cache Components and Partial Prefetching do not work with
// static exports yet, so they stay off.
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  // No inlineCss: the stylesheet stays a linked file. No inline styles, ever.
};

export default nextConfig;
