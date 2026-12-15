import { describe, expect, it } from "vitest";
import { createSessionToken, verifySessionToken } from "./auth.js";

describe("admin sessions", () => {
  it("accepts a signed session until its eight-hour expiry", () => {
    const now = Date.UTC(2026, 11, 14, 12);
    const token = createSessionToken("admin@example.test", "test-secret-that-is-long-enough", now);
    expect(verifySessionToken(token, "test-secret-that-is-long-enough", now + 60_000)).toBe("admin@example.test");
    expect(verifySessionToken(token, "test-secret-that-is-long-enough", now + 8 * 60 * 60 * 1000)).toBeUndefined();
  });

  it("rejects changed signatures and invalid token shapes", () => {
    const token = createSessionToken("admin@example.test", "test-secret-that-is-long-enough");
    expect(verifySessionToken(`${token}x`, "test-secret-that-is-long-enough")).toBeUndefined();
    expect(verifySessionToken("bad.token.parts", "test-secret-that-is-long-enough")).toBeUndefined();
  });
});
