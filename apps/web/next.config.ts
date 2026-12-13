import type { NextConfig } from 'next';

const isGithubPages = process.env.GITHUB_PAGES === 'true';
const rawBasePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').trim();
const basePath = rawBasePath && rawBasePath !== '/' ? `/${rawBasePath.replace(/^\/+|\/+$/g, '')}` : '';

const nextConfig: NextConfig = {
  ...(isGithubPages
    ? {
        output: 'export',
        trailingSlash: true,
        ...(basePath ? { basePath, assetPrefix: `${basePath}/` } : {}),
      }
    : {}),
  transpilePackages: ['@pharmacy/shared'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
