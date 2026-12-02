import { importsHttp } from "@/lib/imports/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return importsHttp(request);
}
export async function POST(request: Request) {
  return importsHttp(request);
}
