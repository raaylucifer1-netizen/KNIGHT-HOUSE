/** @type {import('next').NextConfig} */
export default {
  reactStrictMode: true,
  async rewrites() {
    const backend = (process.env.BACKEND_URL || "http://127.0.0.1:8001").replace(/\/$/, "");
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};
