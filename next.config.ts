import type { NextConfig } from 'next';

// The agent server isn't reachable through the web app: whoever can call it can speak as anyone
const nextConfig: NextConfig = {
  serverExternalPackages: ['pg', 'better-sqlite3'],
  poweredByHeader: false,
};

export default nextConfig;
