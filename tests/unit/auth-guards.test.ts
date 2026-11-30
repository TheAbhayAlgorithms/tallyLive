import { describe, expect, it } from "vitest";
import {
  hashAdminKey,
  requireUser,
  verifyAdminKeyConstantTime,
} from "@/modules/auth/guards";

describe("auth guards & constant-time admin key verification", () => {
  it("requireUser returns userId for authenticated user and throws 401 for anonymous", () => {
    expect(requireUser({ kind: "user", userId: "u_123" })).toEqual({ userId: "u_123" });
    expect(() => requireUser({ kind: "anonymous", voterId: "v_1" })).toThrowError(
      /Sign in is required/,
    );
  });

  it("verifies admin keys in constant time and rejects rotated/invalid keys", () => {
    const key1 = "secret-admin-key-1";
    const key2 = "secret-admin-key-2";
    const hash1 = hashAdminKey(key1);
    const hash2 = hashAdminKey(key2);

    expect(verifyAdminKeyConstantTime(key1, hash1)).toBe(true);
    expect(verifyAdminKeyConstantTime("wrong-key", hash1)).toBe(false);
    expect(verifyAdminKeyConstantTime(key1, null)).toBe(false);
    // After rotation, old key fails against new hash
    expect(verifyAdminKeyConstantTime(key1, hash2)).toBe(false);
    expect(verifyAdminKeyConstantTime(key2, hash2)).toBe(true);
  });
});
