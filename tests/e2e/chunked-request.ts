import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { testBaseURL } from "./fixtures";

/** Sends actual chunked HTTP without a Content-Length header. Never fabricates the API response. */
export function sendChunked(
  pathname: string,
  headers: Record<string, string>,
  chunks: Buffer[],
) {
  return new Promise<{ status: number; body: string }>((resolve, reject) => {
    const target = new URL(pathname, testBaseURL);
    const transport = target.protocol === "https:" ? httpsRequest : httpRequest;
    let finished = false;
    const request = transport(
      target,
      {
        method: "POST",
        headers: { ...headers, "Transfer-Encoding": "chunked" },
      },
      (response) => {
        const data: Buffer[] = [];
        response.on("data", (chunk: Buffer) => data.push(chunk));
        response.on("end", () => {
          finished = true;
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(data).toString("utf8"),
          });
          request.destroy();
        });
        response.on("error", reject);
      },
    );
    request.on("error", (error) => {
      if (!finished) reject(error);
    });
    request.setTimeout(30_000, () =>
      request.destroy(new Error("Chunked QA request timed out")),
    );
    let index = 0;
    function writeNext() {
      while (index < chunks.length && !finished) {
        if (!request.write(chunks[index++])) {
          request.once("drain", writeNext);
          return;
        }
      }
      request.end();
    }
    writeNext();
  });
}
