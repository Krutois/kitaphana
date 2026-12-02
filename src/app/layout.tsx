import type { Metadata } from "next";
import { headers, cookies } from "next/headers";
import localFont from "next/font/local";
import { isLocale } from "@/i18n";
import "./globals.css";
const inter = localFont({
  src: "../../public/fonts/inter/Inter-Variable.ttf",
  display: "swap",
  variable: "--font-inter",
});
export const metadata: Metadata = {
  title: {
    default: "KITAPHANA — Цифрлық кітапхана",
    template: "%s · KITAPHANA",
  },
  description:
    "Қазақ тіліндегі цифрлық кітапхана. Discover books, build your library, and read thoughtfully.",
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const value = (await headers()).get("x-kitaphana-locale") ?? "kk";
  const theme = (await cookies()).get("kitaphana-theme")?.value;
  return (
    <html
      lang={isLocale(value) ? value : "kk"}
      data-theme={theme === "light" ? "light" : "dark"}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <body className={inter.variable}>{children}</body>
    </html>
  );
}
