import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // The snapshot JSON is read server-side from disk; make sure it ships with the deployment.
  outputFileTracingIncludes: { '/**': ['./data/snapshot/latest.json'], '/lp/[address]': ['./data/snapshot/lp-detail.json'] },
};

export default nextConfig;
