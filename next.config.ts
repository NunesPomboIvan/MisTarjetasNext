import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Server Actions están habilitadas por default en Next 14+
    // Las solapas de arriba se precargan completas (ver MainTabs). Si alguna
    // todavía no está, unstable_dynamicOnHover la pide al apoyar el dedo o
    // pasar el mouse, no sólo su skeleton.
    dynamicOnHover: true,
    // Una pantalla precargada se reutiliza hasta 2 min (lo mismo que duran las
    // lecturas en el servidor, ver read-cache.ts). MainTabs la renueva
    // mientras la app está a la vista. Cualquier escritura desde la app igual la descarta al
    // instante: la acción toca la cookie de versión de datos y Next vacía
    // toda la caché de precarga del cliente.
    staleTimes: { static: 120 },
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
  // La pestaña Períodos vivía en /vencimientos/:month. /vencimientos ahora es
  // Finanzas → Vencimientos (servicios + tarjetas); el detalle viejo redirige.
  async redirects() {
    return [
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
