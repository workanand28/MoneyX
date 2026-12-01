/** The Clerk Frontend API origin encoded in a publishable key, if readable. */
export function getClerkOrigin(
  publishableKey: string | undefined,
): string | null {
  const encoded = /^pk_(?:test|live)_(.+)$/.exec(publishableKey ?? "")?.[1];
  if (!encoded) return null;
  const host = Buffer.from(encoded, "base64").toString("utf8");
  return /^[a-z0-9.-]+\$$/i.test(host) ? `https://${host.slice(0, -1)}` : null;
}

/**
 * Pages are partly prerendered and kept for offline use, so they cannot carry a
 * per-request nonce; inline scripts are allowed and every origin is listed.
 */
export function buildContentSecurityPolicy(options: {
  publishableKey: string | undefined;
  development: boolean;
}): string {
  const clerk = getClerkOrigin(options.publishableKey);
  const clerkSources = clerk ? [clerk] : [];
  const captcha = "https://challenges.cloudflare.com";
  // Clerk's sign-in bot protection, which also probes other ports.
  const protect = "https://*.protect.clerk.com:*";
  const images = "https://img.clerk.com";
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      // Tesseract compiles WebAssembly.
      "'wasm-unsafe-eval'",
      // React's development error overlay.
      ...(options.development ? ["'unsafe-eval'"] : []),
      ...clerkSources,
      captcha,
      protect,
    ],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "blob:", "data:", images],
    "font-src": ["'self'"],
    "connect-src": [
      "'self'",
      // Photos are read back from blob URLs, OCR data from data URLs.
      "blob:",
      "data:",
      ...clerkSources,
      protect,
      // What the service worker fetches for a page counts as a connection.
      captcha,
      images,
      ...(options.development ? ["ws:"] : []),
    ],
    "worker-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    "frame-src": [...clerkSources, captcha, protect],
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

export function buildSecurityHeaders(options: {
  publishableKey: string | undefined;
  development: boolean;
}) {
  return [
    {
      key: "Content-Security-Policy",
      value: buildContentSecurityPolicy(options),
    },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(self), microphone=(), geolocation=(), payment=()",
    },
    // Ignored over plain HTTP, so localhost is unaffected.
    {
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains",
    },
  ];
}
