import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // The try-on routes read catalog images from disk to upload them to Clothsy AI.
  outputFileTracingIncludes: {
    '/api/tryon': ['./public/catalog/**/*'],
    '/api/engine': ['./public/catalog/**/*'],
  },
  // sharp is a native module: keep it out of the server bundle.
  serverExternalPackages: ['sharp'],
  poweredByHeader: false,
  async headers() {
    return [
      {
        // Self-hosted MediaPipe runtime and models never change for a given path.
        source: '/mediapipe/:path*',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;
