// next.config.ts
// The app is a static export (out/) served by a Cloudflare Worker, which also
// answers /api/*. Cache Components and Partial Prefetching do not work with
// static exports yet, so they stay off.
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  // The whole stylesheet is about 3 KB, so it goes in the HTML. This saves a
  // render-blocking request. It is the full CSS, not a partial "critical" set.
  experimental: { inlineCss: true },
};

export default nextConfig;
