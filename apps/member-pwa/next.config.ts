import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@gym-saas/api-client', '@gym-saas/types'],
  async headers() {
    return [
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }] },
      { source: '/manifest.webmanifest', headers: [{ key: 'Content-Type', value: 'application/manifest+json' }] },
    ];
  },
};

export default nextConfig;
