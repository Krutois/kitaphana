import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import {
  createFixtureUser,
  deleteFixtureUser,
  mutationHeaders,
  qaDatabase,
} from "./fixtures";

test.afterAll(async () => qaDatabase.$disconnect());

test("reading shelf requires the exact verified file and checksum after revocation or replacement", async ({
  request,
}) => {
  const user = await createFixtureUser(request, "ADMIN");
  const identity = randomUUID();
  const book = await qaDatabase.book.create({
    data: {
      slug: `qa-proof-${identity}`,
      title: `QA proof relationship ${identity}`,
      description:
        "Disposable original CC0 validation fixture, not catalog literature.",
      languageCode: "en",
      visibility: "PUBLISHED",
    },
  });
  try {
    const files = [];
    for (let version = 0; version < 2; version++) {
      const document = await PDFDocument.create();
      document
        .addPage()
        .drawText(`Original CC0 QA validation fixture ${version}`);
      const response = await request.post("/api/admin/uploads", {
        headers: mutationHeaders,
        multipart: {
          bookId: book.id,
          rightsStatus: "AUTHORIZED",
          accessPolicy: "AUTHENTICATED",
          license: "Original QA text, CC0",
          file: {
            name: `proof-${version}.pdf`,
            mimeType: "application/pdf",
            buffer: Buffer.from(await document.save()),
          },
        },
      });
      expect(response.status(), await response.text()).toBe(201);
      files.push(
        await qaDatabase.bookFile.findUniqueOrThrow({
          where: { id: (await response.json()).data.id },
        }),
      );
    }
    await qaDatabase.book.update({
      where: { id: book.id },
      data: { readingAvailability: "AVAILABLE" },
    });
    for (const file of files) {
      await qaDatabase.bookRights.upsert({
        where: { bookFileId: file.id },
        create: {
          bookId: book.id,
          bookFileId: file.id,
          status: "AUTHORIZED",
          license: "Original QA text, CC0",
          jurisdiction: "Disposable QA fixture only",
          evidenceUrl: "https://example.test/qa-proof",
          checkedAt: new Date(),
        },
        update: {},
      });
    }
    const validation = {
      status: "FULLY_READABLE",
      complete: true,
      workType: "nonfiction",
      textLanguage: "en",
      files: [{ bookFileId: files[0].id, sha256: files[0].checksum }],
    };
    const source = await qaDatabase.bookSource.create({
      data: {
        bookId: book.id,
        provider: "GUTENBERG",
        externalId: `qa-proof-${identity}`,
        sourceUrl: "https://example.test/qa-proof",
        metadataLicense: "Disposable QA fixture",
        metadataChecksum: identity,
        rawMetadata: { fullBookValidation: validation },
        fetchedAt: new Date(),
      },
    });
    const visible = async () =>
      (
        await (
          await request.get(`/api/books?shelf=reading&q=${identity}`)
        ).json()
      ).data.map((item: { id: string }) => item.id);
    expect(await visible()).toEqual([book.id]);
    await qaDatabase.bookRights.update({
      where: { bookFileId: files[0].id },
      data: { status: "REVOKED" },
    });
    expect((await request.get(`/api/files/${files[1].id}`)).status()).toBe(200);
    expect(await visible()).toEqual([]);
    await qaDatabase.bookRights.update({
      where: { bookFileId: files[0].id },
      data: { status: "AUTHORIZED" },
    });
    expect(await visible()).toEqual([book.id]);
    await qaDatabase.bookSource.update({
      where: { id: source.id },
      data: {
        rawMetadata: {
          fullBookValidation: {
            ...validation,
            files: [{ bookFileId: files[1].id, sha256: files[0].checksum }],
          },
        },
      },
    });
    expect(await visible()).toEqual([]);
    await qaDatabase.bookSource.update({
      where: { id: source.id },
      data: {
        rawMetadata: {
          fullBookValidation: { ...validation, workType: "poem" },
        },
      },
    });
    expect(await visible()).toEqual([]);
    await qaDatabase.bookSource.update({
      where: { id: source.id },
      data: { rawMetadata: { fullBookValidation: validation } },
    });
    await qaDatabase.bookFile.delete({ where: { id: files[0].id } });
    expect(await visible()).toEqual([]);
    const contradictory = await request.get(
      `/api/books?shelf=reading&availability=METADATA_ONLY&q=${identity}`,
    );
    expect((await contradictory.json()).data).toEqual([]);
    const bibliography = await request.get(
      `/api/books?shelf=bibliography&q=${identity}`,
    );
    expect(
      (await bibliography.json()).data.map((item: { id: string }) => item.id),
    ).toEqual([book.id]);
  } finally {
    await qaDatabase.book.delete({ where: { id: book.id } });
    await deleteFixtureUser(user.id);
  }
});
