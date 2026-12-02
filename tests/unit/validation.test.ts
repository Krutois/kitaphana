import { describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  bookSchema,
  bookmarkSchema,
  loginSchema,
  password,
  profileSchema,
  progressSchema,
  registerSchema,
} from "../../src/lib/validation";

describe("account input validation", () => {
  it("normalizes email and display name without permitting role escalation", () => {
    const payload = {
      name: "  Reader  ",
      email: " READER@example.test ",
      password: "A-long-password-123",
    };
    expect(registerSchema.parse(payload)).toMatchObject({
      name: "Reader",
      email: "reader@example.test",
    });
    expect(
      registerSchema.safeParse({ ...payload, role: "ADMIN" }).success,
    ).toBe(false);
    expect(profileSchema.safeParse({ role: "ADMIN" }).success).toBe(false);
  });

  it("limits bcrypt inputs by UTF-8 bytes to prevent silent truncation", () => {
    expect(password.safeParse("ә".repeat(35) + "1!").success).toBe(true);
    expect(password.safeParse("ә".repeat(36) + "1!").success).toBe(false);
    expect(password.safeParse("short").success).toBe(false);
    expect(password.safeParse("OnlyLettersAreNotEnough").success).toBe(false);
    expect(
      loginSchema.safeParse({
        email: "reader@example.test",
        password: "legacy",
      }).success,
    ).toBe(true);
  });

  it("restricts supported locales, themes and integer reading goals", () => {
    expect(
      profileSchema.safeParse({
        preferredLocale: "kk",
        theme: "sepia",
        readingGoal: 12,
      }).success,
    ).toBe(false);
    expect(
      profileSchema.safeParse({ preferredLocale: "invalid" }).success,
    ).toBe(false);
    expect(profileSchema.safeParse({ readingGoal: 1.5 }).success).toBe(false);
  });
});

describe("reader locations remain format-specific", () => {
  const bookFileId = randomUUID();

  it("accepts EPUB CFI and PDF page as separate validated shapes", () => {
    expect(
      progressSchema.safeParse({
        bookFileId,
        locationType: "EPUB_CFI",
        epubCfi: "epubcfi(/6/2!/4/1:0)",
        progressPercent: 10,
      }).success,
    ).toBe(true);
    expect(
      progressSchema.safeParse({
        bookFileId,
        locationType: "PDF_PAGE",
        pdfPage: 1,
        pdfPageOffset: 0.5,
        progressPercent: 10,
      }).success,
    ).toBe(true);
  });

  it("rejects mixed, mismatched, out-of-range and fractional positions", () => {
    expect(
      progressSchema.safeParse({
        bookFileId,
        locationType: "PDF_PAGE",
        epubCfi: "epubcfi(/6/2)",
        progressPercent: 10,
      }).success,
    ).toBe(false);
    expect(
      progressSchema.safeParse({
        bookFileId,
        locationType: "EPUB_CFI",
        epubCfi: "epubcfi(/6/2)",
        pdfPage: 1,
        progressPercent: 10,
      }).success,
    ).toBe(false);
    expect(
      progressSchema.safeParse({
        bookFileId,
        locationType: "PDF_PAGE",
        pdfPage: 1.5,
        progressPercent: 10,
      }).success,
    ).toBe(false);
    expect(
      progressSchema.safeParse({
        bookFileId,
        locationType: "PDF_PAGE",
        pdfPage: 0,
        progressPercent: 10,
      }).success,
    ).toBe(false);
    expect(
      progressSchema.safeParse({
        bookFileId,
        locationType: "PDF_PAGE",
        pdfPage: 1,
        progressPercent: 101,
      }).success,
    ).toBe(false);
  });

  it("requires exactly one bookmark location", () => {
    expect(
      bookmarkSchema.safeParse({ bookFileId, label: "Nothing" }).success,
    ).toBe(false);
    expect(
      bookmarkSchema.safeParse({
        bookFileId,
        pdfPage: 1,
        epubCfi: "epubcfi(/6/2)",
      }).success,
    ).toBe(false);
    expect(
      bookmarkSchema.safeParse({ bookFileId, pdfPage: 1, label: "Chapter" })
        .success,
    ).toBe(true);
  });
});

describe("catalog authoring constraints", () => {
  const book = {
    slug: "qa-book",
    title: "QA Book",
    description: "Original licensed test content",
    languageCode: "en",
  };

  it.each([
    "javascript:alert(1)",
    "http://insecure.example/cover.jpg",
    "file:///private/cover.jpg",
  ])("rejects unsafe cover URL %s", (coverUrl) => {
    expect(bookSchema.safeParse({ ...book, coverUrl }).success).toBe(false);
  });

  it("accepts public HTTPS covers or validated local cover endpoints", () => {
    expect(
      bookSchema.safeParse({
        ...book,
        coverUrl: "https://images.example.test/cover.jpg",
      }).success,
    ).toBe(true);
    expect(
      bookSchema.safeParse({ ...book, coverUrl: `/api/covers/${randomUUID()}` })
        .success,
    ).toBe(true);
  });
});
