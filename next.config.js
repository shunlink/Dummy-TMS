/** @type {import('next').NextConfig} */

const securityHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "geolocation=(self), camera=(self), microphone=()",
  },
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    serverComponentsExternalPackages: [
      "bullmq",
      "puppeteer-core",
      "puppeteer",
      "@sparticuz/chromium",
    ],
    // @sparticuz/chromium ships brotli archives under bin/; without this, Vercel omits them → libnss3.so errors.
    outputFileTracingIncludes: {
      "/api/trips/[id]/lr/regenerate": ["./node_modules/@sparticuz/chromium/bin/**"],
      "/api/trips/[id]/lr": ["./node_modules/@sparticuz/chromium/bin/**"],
      "/api/indents/[id]/create-trip": ["./node_modules/@sparticuz/chromium/bin/**"],
      "/api/invoices/[id]/pdf": ["./node_modules/@sparticuz/chromium/bin/**"],
      "/api/integration/bidding/client/invoices/[invoiceId]/pdf": [
        "./node_modules/@sparticuz/chromium/bin/**",
      ],
    },
  },
  webpack: (config) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      "@valkey/valkey-glide": false,
    };
    return config;
  },
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
  async redirects() {
    return [
      {
        source: "/",
        has: [{ type: "query", key: "ref", value: "shunlink" }],
        destination: "/welcome?ref=shunlink",
        permanent: false,
      },
      {
        source: "/onboard",
        destination: "/welcome?ref=shunlink",
        permanent: false,
      },
    ];
  },
};

module.exports = nextConfig;
