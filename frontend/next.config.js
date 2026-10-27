/** @type {import('next').NextConfig} */

const isDev = process.env.NODE_ENV !== "production";

function origin(url, fallback) {
  try {
    return new URL(url).origin;
  } catch {
    return fallback;
  }
}

const apiOrigin = origin(process.env.NEXT_PUBLIC_API_BASE_URL, "http://localhost:4000");
const wsOrigin = origin(process.env.NEXT_PUBLIC_WS_URL, apiOrigin);
const wsScheme = wsOrigin.replace(/^http/, "ws");

// Content-Security-Policy limits where scripts may load from and where the app may connect,
// reducing the impact of an injected script (tokens live in this origin's storage).
// 'unsafe-inline' scripts are required by Next.js App Router without a nonce setup.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' ${apiOrigin} ${wsOrigin} ${wsScheme}${isDev ? " ws: http://localhost:*" : ""}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  eslint: { ignoreDuringBuilds: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Microphone is needed for the elder voice assistant; nothing else.
          { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self), payment=()" },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
