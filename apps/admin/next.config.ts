import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@gym-saas/api-client', '@gym-saas/types', '@gym-saas/ui'],
  async rewrites() {
    const target = process.env.API_BASE_URL ?? 'http://localhost:3001';
    // Fallback keeps real route handlers (notably the platform BFF) ahead of
    // the generic API proxy; unmatched /api/* paths still reach the API.
    return {
      fallback: [{ source: '/api/:path*', destination: `${target}/api/:path*` }],
    };
  },
};

export default nextConfig;
