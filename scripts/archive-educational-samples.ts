import "dotenv/config";
import { db } from "../src/lib/db";

async function main() {
  const result = await db.book.updateMany({
    where: { sampleContent: true, visibility: "PUBLISHED" },
    data: { visibility: "DRAFT" },
  });
  console.log(JSON.stringify({ archivedEducationalSamples: result.count }));
}
main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
