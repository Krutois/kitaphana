import { NextResponse, type NextRequest } from "next/server";
import { isLocale } from "@/i18n";
export function proxy(request: NextRequest) {
  const value = request.nextUrl.pathname.split("/")[1];
  const headers = new Headers(request.headers);
  headers.set("x-kitaphana-locale", isLocale(value) ? value : "kk");
  return NextResponse.next({ request: { headers } });
}
export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|fonts|covers|reader-assets).*)",
  ],
};
