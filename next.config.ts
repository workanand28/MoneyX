import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";
import { buildSecurityHeaders } from "./src/lib/security-headers";

function revisionForFiles(files: string[]) {
  const hash = createHash("sha256");
  for (const file of files) {
    hash.update(readFileSync(new URL(file, import.meta.url)));
  }
  return hash.digest("hex");
}

const ocrAssets = [
  "./public/tesseract/worker.min.js",
  "./public/tesseract/lang/eng.traineddata.gz",
  "./public/tesseract/core/tesseract-core-lstm.wasm.js",
  "./public/tesseract/core/tesseract-core-lstm.wasm",
  "./public/tesseract/core/tesseract-core-simd-lstm.wasm.js",
  "./public/tesseract/core/tesseract-core-simd-lstm.wasm",
  "./public/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js",
  "./public/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm",
];

const nextConfig: NextConfig = {
  // E2E builds separately so it never replaces the normal build output.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  cacheComponents: true,
  partialPrefetching: true,
  // Files the summary PDF reads at runtime, which imports alone do not reveal.
  outputFileTracingIncludes: {
    "/api/summary/pdf": ["./assets/fonts/**/*"],
  },
  poweredByHeader: false,
  // `next dev` blocks its scripts for any host but localhost, so a phone
  // opening http://192.168.x.x:3000 got HTML that never became interactive.
  // Private network ranges only; production is unaffected.
  allowedDevOrigins: [
    "192.168.*.*",
    "10.*.*.*",
    ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*.*`),
    "*.local",
    // HTTPS tunnels, for the camera and install prompt, which need HTTPS.
    "*.trycloudflare.com",
    "*.ngrok-free.app",
  ],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: buildSecurityHeaders({
          publishableKey: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
          development: process.env.NODE_ENV !== "production",
        }),
      },
    ];
  },
  // Serwist adds a webpack config; this tells Turbopack (dev) that is expected.
  turbopack: {},
};

export default withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  disable: process.env.NODE_ENV !== "production",
  // PwaProvider registers the worker and survives a failed registration;
  // the plugin's own injected call throws an uncaught error instead.
  register: false,
  additionalPrecacheEntries: [
    {
      url: "/offline",
      revision: revisionForFiles([
        "./src/app/offline/page.tsx",
        "./src/app/layout.tsx",
        "./src/app/globals.css",
      ]),
    },
    {
      url: "/icon-192.png",
      revision: revisionForFiles(["./public/icon-192.png"]),
    },
    {
      url: "/icon-512.png",
      revision: revisionForFiles(["./public/icon-512.png"]),
    },
    {
      url: "/icon-maskable.png",
      revision: revisionForFiles(["./public/icon-maskable.png"]),
    },
    ...ocrAssets.map((file) => ({
      url: file.replace("./public", ""),
      revision: revisionForFiles([file]),
    })),
  ],
})(nextConfig);
