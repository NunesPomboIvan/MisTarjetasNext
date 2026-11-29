import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Server Actions están habilitadas por default en Next 14+
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
  // La pestaña Períodos vivía en /vencimientos (nombre que se confundía con
  // la pantalla Vencimientos, en /pagos). Redirigimos los links viejos.
  async redirects() {
    return [
      { source: "/vencimientos", destination: "/periodos", permanent: false },
      { source: "/vencimientos/:month", destination: "/periodos/:month", permanent: false },
    ];
  },
  // Headers de seguridad
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        ],
      },
    ];
  },
};

export default nextConfig;
