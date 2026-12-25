/** @type {import('next').NextConfig} */
// Cabeçalhos de segurança básicos (30/09/2026): impede o app de ser embutido
// em outro site (clickjacking), de ter o tipo de arquivo "adivinhado" pelo
// navegador e limita o que vai no Referer.
const cabecalhosDeSeguranca = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig = {
  async headers() {
    return [
      { source: "/:path*", headers: cabecalhosDeSeguranca },
      // Logo da tela de abertura: fica no aparelho por um dia (e, depois disso, o app
      // abre com a cópia guardada enquanto confere se mudou).
      { source: "/loading-icon.png", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=2592000" }] },
    ];
  },
  // O otimizador de imagens do Next (/_next/image) fica desligado: o app não usa
  // (as miniaturas são nossas, em /api/miniatura) e ele tem falhas de segurança conhecidas.
  images: { unoptimized: true },
};

export default nextConfig;
