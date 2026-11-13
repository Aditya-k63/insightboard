/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The Docker image runs the app from the minimal server bundle produced by
  // the standalone output, which keeps the runtime image small.
  output: 'standalone',
  poweredByHeader: false,
  eslint: {
    // Linting is a separate CI step (`npm run lint`); keeping it out of `next
    // build` avoids failing a production build on a style nit.
    ignoreDuringBuilds: true,
  },
};

export default nextConfig;
