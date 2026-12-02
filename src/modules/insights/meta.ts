export type DeviceClass = "mobile" | "tablet" | "desktop";
export type ReferrerSource =
  | "direct"
  | "qr"
  | "whatsapp"
  | "x"
  | "linkedin"
  | "email"
  | "other";

export function parseDeviceClass(userAgent: string): DeviceClass {
  const ua = userAgent.toLowerCase();
  if (/ipad|tablet|playbook|silk|(android(?!.*mobi))/i.test(ua)) {
    return "tablet";
  }
  if (/mobile|iphone|ipod|android.*mobi|windows phone|blackberry/i.test(ua)) {
    return "mobile";
  }
  return "desktop";
}

export function parseBrowserFamily(userAgent: string): string {
  const ua = userAgent.toLowerCase();
  if (ua.includes("edg/")) return "Edge";
  if (ua.includes("firefox/")) return "Firefox";
  if (ua.includes("chrome/") && !ua.includes("edg/")) return "Chrome";
  if (ua.includes("safari/") && !ua.includes("chrome/")) return "Safari";
  return "Other";
}

export function resolveReferrerSource(
  shareParam: string | null | undefined,
  refererHeader: string | null | undefined,
): ReferrerSource {
  const s = shareParam?.trim().toLowerCase();
  if (s === "qr") return "qr";
  if (s === "whatsapp") return "whatsapp";
  if (s === "x" || s === "twitter") return "x";
  if (s === "linkedin") return "linkedin";
  if (s === "email") return "email";

  if (!refererHeader) return "direct";
  const ref = refererHeader.toLowerCase();
  if (ref.includes("wa.me") || ref.includes("whatsapp")) return "whatsapp";
  if (ref.includes("t.co") || ref.includes("twitter.com") || ref.includes("x.com")) {
    return "x";
  }
  if (ref.includes("linkedin.com")) return "linkedin";
  return "other";
}

export function extractCountryHeader(headers: Headers): string | null {
  const raw =
    headers.get("x-vercel-ip-country") ??
    headers.get("cf-ipcountry") ??
    headers.get("x-country-code");
  if (!raw) return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
}

export function shouldSkipViewTracking(headers: Headers): boolean {
  const dnt = headers.get("dnt")?.trim();
  const gpc = headers.get("sec-gpc")?.trim();
  return dnt === "1" || gpc === "1";
}
