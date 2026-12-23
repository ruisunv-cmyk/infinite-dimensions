import type { NextConfig } from 'next';

/**
 * GitHub Pages project sites live under a sub-path
 * (https://<user>.github.io/<repo>/), so the build needs to know its base path.
 * The deploy workflow passes the value from actions/configure-pages as
 * NEXT_PUBLIC_BASE_PATH. Locally (and for user/org sites or custom domains)
 * it is empty and the app is served from the root.
 */
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Static HTML/CSS/JS export to ./out — no Node server required (GitHub Pages).
  output: 'export',
  images: { unoptimized: true },
  ...(basePath ? { basePath } : {}),
};

export default nextConfig;
