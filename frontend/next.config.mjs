/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,

  // When NEXT_PUBLIC_API_URL is empty, the dashboard calls /api on the same
  // origin. Next.js proxies those calls to the backend on port 4000, which
  // also avoids cross-domain session-cookie issues in production.
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: "http://127.0.0.1:4000/api/:path*",
      },
      {
        source: "/admin/:path*",
        destination: "http://127.0.0.1:4000/admin/:path*",
      },
    ];
  },
};

export default nextConfig;
