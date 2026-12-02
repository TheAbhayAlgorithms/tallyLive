import fs from "fs";
import path from "path";
import zlib from "zlib";
import { describe, expect, it } from "vitest";
import { buildSecurityHeaders } from "@/lib/security-headers";
import {
  createEmbedToken,
  isOriginAllowedForEmbed,
  verifyEmbedToken,
} from "@/modules/embed/token";

describe("Feature 16 — Embed tokens, origin checks, CSP & bundle budget", () => {
  it("issues and verifies 24h HMAC embed tokens and rejects tampered or expired tokens", () => {
    const now = Date.now();
    const issued = createEmbedToken("poll-123", now);
    const verified = verifyEmbedToken(issued.token, now + 1000);
    expect(verified?.pollId).toBe("poll-123");
    expect(verified?.nonce).toBeTruthy();

    // Tampered
    expect(verifyEmbedToken(`${issued.token}tamper`, now)).toBeNull();
    // Expired (> 24h)
    expect(verifyEmbedToken(issued.token, now + 25 * 60 * 60 * 1000)).toBeNull();
  });

  it("validates allowedOrigins cleanly", () => {
    expect(isOriginAllowedForEmbed("https://blog.example.com", [])).toBe(true);
    expect(
      isOriginAllowedForEmbed("https://blog.example.com", ["https://blog.example.com"]),
    ).toBe(true);
    expect(
      isOriginAllowedForEmbed("https://evil.example.com", ["https://blog.example.com"]),
    ).toBe(false);
  });

  it("allows frame-ancestors only on /embed/* and keeps embed.js under 3 KB gzip", () => {
    const embedHeaders = buildSecurityHeaders({ nonce: "n1", pathname: "/embed/AbC12xY" });
    expect(embedHeaders["Content-Security-Policy"]).toContain("frame-ancestors *");

    const normalHeaders = buildSecurityHeaders({ nonce: "n1", pathname: "/p/AbC12xY" });
    expect(normalHeaders["Content-Security-Policy"]).toContain("frame-ancestors 'none'");

    const embedJsPath = path.join(process.cwd(), "public", "embed.js");
    const raw = fs.readFileSync(embedJsPath);
    const gzipped = zlib.gzipSync(raw);
    expect(gzipped.byteLength).toBeLessThan(3 * 1024);
  });
});
