import type { NextConfig } from 'next';

const config: NextConfig = {
  output: 'export',
  // GitHub Pages serves the site from /<repo>. Set this in CI, empty for local use.
  basePath: process.env.EARSHOT_BASE_PATH ?? '',
  images: { unoptimized: true },
  // Write runs/a/b/index.html, so plain static hosts (GitHub Pages) serve clean URLs.
  trailingSlash: true,
  transpilePackages: ['@earshot/core'],
};

export default config;
