import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@gym-saas/api-client', '@gym-saas/types', '@gym-saas/ui'],
  /**
   * Spec-compatible aliases. The canonical implementation stays flat inside
   * the admin app; these redirects never alter authorization because every
   * destination is still guarded by its own layout or server-side session.
   */
  async redirects() {
    return [
      { source: '/app', destination: '/', permanent: false },
      { source: '/app/:path*', destination: '/:path*', permanent: false },
      { source: '/workspace', destination: '/', permanent: false },
      { source: '/workspace/:path*', destination: '/:path*', permanent: false },
      { source: '/trainer', destination: '/fitness/trainers', permanent: false },
      { source: '/super-admin/dashboard', destination: '/super-admin', permanent: false },
    ];
  },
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
