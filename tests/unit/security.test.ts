import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/lib/db", () => ({ db: {} }));
import {
  ApiError,
  checkOrigin,
  hashToken,
  requestIdentity,
} from "../../src/lib/security";

describe("mutation origin boundary", () => {
  beforeEach(() => vi.stubEnv("NEXTAUTH_URL", "https://library.example.test"));
  afterEach(() => vi.unstubAllEnvs());

  it("accepts same-origin mutations", () => {
    expect(() =>
      checkOrigin(
        new Request("https://library.example.test/api/favorites/book", {
          method: "PUT",
          headers: { origin: "https://library.example.test" },
        }),
      ),
    ).not.toThrow();
  });

  it.each([
    undefined,
    "https://attacker.example",
    "null",
    "https://library.example.test.attacker.example",
  ])("rejects missing, opaque or attacker origin %s", (origin) => {
    const request = new Request("https://library.example.test/api/auth/login", {
      method: "POST",
      headers: origin ? { origin } : {},
    });
    expect(() => checkOrigin(request)).toThrow(ApiError);
    try {
      checkOrigin(request);
    } catch (error) {
      expect(error).toMatchObject({ status: 403, code: "INVALID_ORIGIN" });
    }
  });

  it("rejects cross-site fetch metadata even with matching Origin", () => {
    expect(() =>
      checkOrigin(
        new Request("https://library.example.test/api/me", {
          method: "PATCH",
          headers: {
            origin: "https://library.example.test",
            "sec-fetch-site": "cross-site",
          },
        }),
      ),
    ).toThrow(ApiError);
  });

  it("accepts loopback aliases only for the configured HTTP port", () => {
    vi.stubEnv("NEXTAUTH_URL", "http://127.0.0.1:3000");
    const mutation = (origin: string, site = "same-origin") =>
      new Request("http://localhost:3000/api/auth/register", {
        method: "POST",
        headers: { origin, "sec-fetch-site": site },
      });
    expect(() => checkOrigin(mutation("http://localhost:3000"))).not.toThrow();
    expect(() => checkOrigin(mutation("http://[::1]:3000"))).not.toThrow();
    expect(() => checkOrigin(mutation("http://localhost:3001"))).toThrow(
      ApiError,
    );
    expect(() =>
      checkOrigin(mutation("http://localhost:3000", "cross-site")),
    ).toThrow(ApiError);
  });

  it.each(["GET", "HEAD", "OPTIONS"])(
    "permits safe method %s without an Origin header",
    (method) => {
      expect(() =>
        checkOrigin(
          new Request("https://library.example.test/api/books", { method }),
        ),
      ).not.toThrow();
    },
  );
});

describe("recovery token hashing and proxy identity", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("hashes a token to deterministic SHA-256 without returning plaintext", () => {
    expect(hashToken("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(hashToken("abc")).not.toBe(hashToken("abcd"));
  });

  it("ignores spoofable forwarding headers by default", () => {
    vi.stubEnv("TRUST_PROXY", "false");
    expect(
      requestIdentity(
        new Request("https://library.example.test", {
          headers: { "x-forwarded-for": "203.0.113.7" },
        }),
      ),
    ).toBe("shared");
  });

  it("uses only the first forwarded address when a trusted proxy is configured", () => {
    vi.stubEnv("TRUST_PROXY", "true");
    expect(
      requestIdentity(
        new Request("https://library.example.test", {
          headers: { "x-forwarded-for": "203.0.113.7, 203.0.113.8" },
        }),
      ),
    ).toBe("203.0.113.7");
  });
});
