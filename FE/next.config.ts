// FE/next.config.ts
import type { NextConfig } from "next";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
  output: "standalone",

  // /_next/image (Next 16.3.5) bisa macet permanen per varian gambar bila klien membatalkan request di tengah jalan,
  // sampai server di-restart. Semua gambar di sini aset statis kecil, jadi disajikan langsung tanpa optimisasi.
  images: { unoptimized: true },

  webpack(config) {
    config.module.rules.push({
      test: /\.svg$/,
      use: ["@svgr/webpack"],
    });
    return config;
  },

  turbopack: {
    rules: {
      "*.svg": {
        loaders: ["@svgr/webpack"],
        as: "*.js",
      },
    },
  },

  async rewrites() {
    return [
      {
        source: "/api/auth/:path*",
        destination: `${BACKEND_URL}/api/auth/:path*`,
      },
      {
        source: "/api/backend/:path*",
        destination: `${BACKEND_URL}/api/:path*`,
      },
      // API v1 untuk aplikasi mobile: klien native memanggil origin publik yang sama (Nginx -> FE), dan FE meneruskan
      // ke BE (BE tidak pernah diexpose langsung). Header Authorization dan X-Real-IP ikut diteruskan apa adanya.
      {
        source: "/api/v1/:path*",
        destination: `${BACKEND_URL}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;