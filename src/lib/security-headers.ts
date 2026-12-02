export interface SecurityHeadersInput {
  nonce: string;
  pathname: string;
  isDev?: boolean;
}

/**
 * Builds strict security headers for every HTML & API response:
 * - CSP with per-request nonce (no script unsafe-inline)
 * - frame-ancestors 'none' everywhere except /embed routes
 * - HSTS, X-Content-Type-Options, Referrer-Policy, Permissions-Policy
 */
export function buildSecurityHeaders({
  nonce,
  pathname,
  isDev = false,
}: SecurityHeadersInput): Record<string, string> {
  const isEmbed = pathname.startsWith("/embed");
  const isDocs = pathname.startsWith("/docs");
  const frameAncestors = isEmbed ? "frame-ancestors *" : "frame-ancestors 'none'";

  const scriptSrcParts = ["'self'", `'nonce-${nonce}'`];
  if (isDev) {
    scriptSrcParts.push("'unsafe-eval'");
  }
  if (isDocs) {
    scriptSrcParts.push("https://cdn.jsdelivr.net");
  }

  const csp = [
    "default-src 'self'",
    `script-src ${scriptSrcParts.join(" ")}`,
    `style-src 'self' 'unsafe-inline'${isDocs ? " https://cdn.jsdelivr.net" : ""}`,
    "img-src 'self' data: blob:",
    `font-src 'self' data:${isDocs ? " https://cdn.jsdelivr.net" : ""}`,
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    frameAncestors,
  ].join("; ");

  return {
    "Content-Security-Policy": csp,
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
}
