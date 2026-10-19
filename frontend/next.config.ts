import type { NextConfig } from "next";

const djangoExport = process.env.NEXT_BUILD_TARGET === 'django';

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  output: djangoExport ? "export" : "standalone",
  ...(djangoExport ? {
    assetPrefix: '/static/frontend',
    images: { unoptimized: true },
  } : {}),
  reactStrictMode: false,
  turbopack: {
    root: process.cwd(),
  },

  allowedDevOrigins: [
    "192.168.133.1",
  ],
};

export default nextConfig;
