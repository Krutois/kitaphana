import { describe, expect, it } from "vitest";
import { officialAccessLinks } from "../../src/lib/official-access";

const link = {
  kind: "READ",
  url: "https://publisher.example/book/read",
  label: "Publisher",
};

describe("official access review and URL boundary", () => {
  it.each([undefined, null, false, "true", 1])(
    "does not expose links without the exact review flag",
    (verified) => {
      expect(
        officialAccessLinks({
          officialAccessLinksVerified: verified,
          officialAccessLinks: [link],
        }),
      ).toEqual([]);
    },
  );

  it("returns reviewed HTTPS reading and purchase links without changing their meaning", () => {
    expect(
      officialAccessLinks({
        officialAccessLinksVerified: true,
        officialAccessLinks: [
          link,
          {
            kind: "BUY",
            url: "https://publisher.example/book?edition=2024",
            label: " Publisher store ",
          },
        ],
      }),
    ).toEqual([
      link,
      {
        kind: "BUY",
        url: "https://publisher.example/book?edition=2024",
        label: "Publisher store",
      },
    ]);
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,unsafe",
    "http://publisher.example/read",
    "https://username:password@publisher.example/read",
    "https://username@publisher.example/read",
    "//publisher.example/read",
    "not a URL",
  ])(
    "rejects executable, insecure, credential-bearing or ambiguous URL: %s",
    (url) => {
      expect(
        officialAccessLinks({
          officialAccessLinksVerified: true,
          officialAccessLinks: [{ ...link, url }],
        }),
      ).toEqual([]);
    },
  );

  it("retains valid links while dropping malformed entries and unsupported actions", () => {
    expect(
      officialAccessLinks({
        officialAccessLinksVerified: true,
        officialAccessLinks: [
          null,
          { ...link, kind: "DOWNLOAD" },
          { ...link, label: "   " },
          link,
        ],
      }),
    ).toEqual([link]);
  });
});
