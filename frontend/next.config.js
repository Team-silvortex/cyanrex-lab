const { buildContentSecurityPolicy } = require("./config/security-headers");
const { readFileSync } = require("node:fs");

// The asset sync verifies this inventory. Inline only the patched filename, never the manifest.
const inventory = readFileSync(require.resolve("./scripts/monaco-assets.sha256"), "utf8");
const cores = [...inventory.matchAll(/^[a-f0-9]{64}  (editor\.api-cyanrex-[a-f0-9]{16}\.js)\r?$/gm)];
if (cores.length !== 1) throw new Error("Expected one patched Monaco core in the asset inventory");
const monacoCore = cores[0][1];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  env: { CYANREX_MONACO_CORE: monacoCore },
  webpack(config, { dev }) {
    if (!dev) {
      // Compress reusable build artifacts only. Dev and the served files keep their defaults.
      if (config.cache?.type === "filesystem") config.cache.compression = "gzip";
      config.module.rules.push({
        test: /[\\/]src[\\/]i18n[\\/]catalog\.ts$/,
        resourceQuery: /^$/,
        use: require.resolve("./config/catalog-loader.cjs"),
      });
    }
    return config;
  },
  // Only the Docker builder packages a self-contained server. Local builds use next start.
  ...(process.env.CYANREX_NEXT_STANDALONE === "1" ? { output: "standalone" } : {}),
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Content-Security-Policy",
            value: buildContentSecurityPolicy(process.env.NEXT_PUBLIC_ENGINE_URL),
          },
        ],
      },
      // Only this patched file has a content-derived name. Revalidate the AMD entry and CSS.
      {
        source: "/monaco/vs/" + monacoCore,
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/personal/:file(draft\\.html|offline\\.js|files\\.html|files-offline\\.js)",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      ...[["offline.js", "draft.html"], ["files-offline.js", "files.html"]].map(([script, page]) => ({
        source: "/personal/" + script,
        headers: [
          { key: "Content-Security-Policy", value: "default-src 'none'; base-uri 'none'; frame-ancestors 'none'" },
          { key: "Service-Worker-Allowed", value: "/personal/" + page },
        ],
      })),
      {
        source: "/join",
        headers: [
          { key: "Cache-Control", value: "no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
