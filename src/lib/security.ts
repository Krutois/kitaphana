import { createHash } from "node:crypto";
import { db } from "./db";
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
  }
}
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export const rateLimitKey = (key: string) => hashToken(`utc-v2:${key}`);
const loopbackHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);
export function checkOrigin(request: Request) {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return;
  const origin = request.headers.get("origin");
  const allowed = process.env.NEXTAUTH_URL ?? process.env.APP_URL;
  const configured = allowed ? new URL(allowed) : null;
  let accepted = Boolean(configured && origin === configured.origin);
  if (
    !accepted &&
    configured?.protocol === "http:" &&
    loopbackHosts.has(configured.hostname)
  ) {
    // Permit the equivalent local addresses only when the configured site is local.
    for (const hostname of loopbackHosts) {
      const alias = new URL(configured.origin);
      alias.hostname = hostname;
      if (origin === alias.origin) accepted = true;
    }
  }
  if (!accepted)
    throw new ApiError(403, "INVALID_ORIGIN", "Request origin is not allowed.");
  if (request.headers.get("sec-fetch-site") === "cross-site")
    throw new ApiError(403, "INVALID_ORIGIN", "Cross-site request rejected.");
}
export async function rateLimit(
  key: string,
  limit: number,
  windowSeconds = 900,
  executor: Pick<typeof db, "$queryRaw"> = db,
) {
  const safeKey = rateLimitKey(key);
  const legacyKey = hashToken(key);
  // Versioned UTC windows retain the effective expiry/count of legacy local-time
  // windows on first use. No old rows or active budgets are discarded.
  const rows = await executor.$queryRaw<
    Array<{ count: number; resetAt: Date }>
  >`
    WITH legacy AS (
      SELECT "count", ("resetAt" AT TIME ZONE current_setting('TimeZone')) AT TIME ZONE 'UTC' AS expires
      FROM "RateLimit" WHERE "key" = ${legacyKey}
    )
    INSERT INTO "RateLimit" ("key", "count", "resetAt")
    SELECT ${safeKey},
      CASE WHEN legacy.expires > (NOW() AT TIME ZONE 'UTC') THEN legacy."count" + 1 ELSE 1 END,
      CASE WHEN legacy.expires > (NOW() AT TIME ZONE 'UTC') THEN legacy.expires
        ELSE (NOW() AT TIME ZONE 'UTC') + (${windowSeconds} * interval '1 second') END
    FROM (SELECT 1) seed LEFT JOIN legacy ON TRUE
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."resetAt" <= (NOW() AT TIME ZONE 'UTC') THEN 1 ELSE "RateLimit"."count" + 1 END,
      "resetAt" = CASE WHEN "RateLimit"."resetAt" <= (NOW() AT TIME ZONE 'UTC') THEN
        (NOW() AT TIME ZONE 'UTC') + (${windowSeconds} * interval '1 second') ELSE "RateLimit"."resetAt" END
    RETURNING "count", "resetAt"`;
  if (rows[0].count > limit)
    throw new ApiError(
      429,
      "RATE_LIMITED",
      "Too many requests. Try again later.",
      Math.max(1, Math.ceil((rows[0].resetAt.getTime() - Date.now()) / 1000)),
    );
}
export function requestIdentity(request: Request) {
  // Only trust a forwarding header when a known reverse proxy strips client input.
  return process.env.TRUST_PROXY === "true"
    ? (request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
        "unknown")
    : "shared";
}
