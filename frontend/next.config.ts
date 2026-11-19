import type { NextConfig } from "next";

const djangoExport = process.env.NEXT_BUILD_TARGET === 'django';

const nextConfig: NextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  output: djangoExport ? "export" : "standalone",
  ...(!djangoExport ? {
    async rewrites() {
      const configured = process.env.API_INTERNAL_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000/api/v1';
      const backend = new URL(configured, 'http://localhost:8000').origin;
      return { beforeFiles: [
        { source: '/robots.txt', destination: `${backend}/robots.txt` },
        { source: '/sitemap.xml', destination: `${backend}/sitemap.xml` },
        { source: '/sitemap-:section-:page.xml', destination: `${backend}/sitemap-:section-:page.xml` },
      ] };
    },
  } : {}),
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
