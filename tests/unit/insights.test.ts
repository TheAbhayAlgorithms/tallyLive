import { describe, expect, it } from "vitest";
import {
  extractCountryHeader,
  parseBrowserFamily,
  parseDeviceClass,
  resolveReferrerSource,
  shouldSkipViewTracking,
} from "@/modules/insights/meta";

describe("Feature 19 — Privacy-first insights metadata parsers", () => {
  it("parses device class and browser family from User-Agent", () => {
    expect(parseDeviceClass("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile")).toBe(
      "mobile",
    );
    expect(parseDeviceClass("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("tablet");
    expect(parseDeviceClass("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")).toBe("desktop");

    expect(parseBrowserFamily("Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36")).toBe("Chrome");
    expect(parseBrowserFamily("Mozilla/5.0 Chrome/120.0.0.0 Edg/120.0.0.0")).toBe("Edge");
    expect(parseBrowserFamily("Mozilla/5.0 Firefox/121.0")).toBe("Firefox");
  });

  it("resolves share source & country headers and respects DNT / Sec-GPC", () => {
    expect(resolveReferrerSource("whatsapp", null)).toBe("whatsapp");
    expect(resolveReferrerSource("qr", null)).toBe("qr");
    expect(resolveReferrerSource(null, "https://t.co/abc")).toBe("x");
    expect(resolveReferrerSource(null, null)).toBe("direct");

    const h1 = new Headers({ "x-vercel-ip-country": "in" });
    expect(extractCountryHeader(h1)).toBe("IN");

    expect(shouldSkipViewTracking(new Headers({ dnt: "1" }))).toBe(true);
    expect(shouldSkipViewTracking(new Headers({ "sec-gpc": "1" }))).toBe(true);
    expect(shouldSkipViewTracking(new Headers())).toBe(false);
  });
});
