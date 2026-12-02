"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  BookOpen,
  Search,
  Heart,
  Menu,
  X,
  Sun,
  Moon,
  ArrowUpRight,
} from "lucide-react";
import { dictionary, locales, type Locale } from "@/i18n";
import { Button } from "../ui/button";
import { useSession } from "./session";
import { mutate } from "../api";
import { usePreference, savePreference } from "../storage";
import { libraryMessages } from "@/i18n/real-library";
export function LanguageSelect({ locale }: { locale: Locale }) {
  const path = usePathname(),
    router = useRouter();
  const d = dictionary(locale);
  return (
    <select
      className="locale-select"
      aria-label={d.language}
      value={locale}
      onChange={(e) => {
        const value = e.target.value;
        document.cookie = `locale=${value};path=/;max-age=31536000;SameSite=Lax`;
        void mutate("/api/me", "PATCH", { preferredLocale: value }).catch(
          () => {},
        );
        router.push(
          path.replace(/^\/(kk|ru|en)(?=\/|$)/, `/${value}`) +
            (window.location.search || ""),
        );
      }}
    >
      {locales.map((l) => (
        <option key={l} value={l}>
          {l === "kk" ? "Қазақша" : l === "ru" ? "Русский" : "English"}
        </option>
      ))}
    </select>
  );
}
export function Header({ locale }: { locale: Locale }) {
  const d = dictionary(locale),
    path = usePathname(),
    { me } = useSession();
  const [open, setOpen] = useState(false);
  const theme = usePreference("kitaphana-theme", me?.user.theme ?? "dark");
  useEffect(() => {
    document.documentElement.lang = locale;
    const preference = theme;
    document.documentElement.dataset.theme =
      preference === "system"
        ? matchMedia("(prefers-color-scheme:light)").matches
          ? "light"
          : "dark"
        : preference;
  }, [locale, theme]);
  function toggleTheme() {
    const value = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = value;
    savePreference("kitaphana-theme", value);
    document.cookie = `kitaphana-theme=${value};path=/;max-age=31536000;SameSite=Lax`;
    void mutate("/api/me", "PATCH", { theme: value }).catch(() => {});
  }
  const links = [
    { href: `/${locale}`, label: d.home },
    { href: `/${locale}/catalog`, label: d.catalog },
    { href: `/${locale}/collections`, label: d.collections },
  ];
  const nav = (
    <>
      {links.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          aria-current={path === link.href ? "page" : undefined}
          onClick={() => setOpen(false)}
        >
          {link.label}
        </Link>
      ))}
    </>
  );
  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link href={`/${locale}`} className="brand" aria-label="KITAPHANA">
          <BookOpen size={25} strokeWidth={1.5} />
          <span>
            KITAPHANA<span className="brand-dot">.</span>
          </span>
        </Link>
        <nav className="desktop-nav" aria-label={d.menu}>
          {nav}
        </nav>
        <div className="header-actions">
          <Link
            className="icon-link"
            href={`/${locale}/catalog?focus=search`}
            aria-label={d.search}
          >
            <Search size={20} />
          </Link>
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={`${d.theme}: ${theme === "dark" ? d.dark : d.light}`}
          >
            {theme === "dark" ? <Moon size={19} /> : <Sun size={19} />}
          </Button>
          <div className="desktop-language">
            <LanguageSelect locale={locale} />
          </div>
          <Link
            className="icon-link desktop-favorites"
            href={`/${locale}/library?tab=favorites`}
            aria-label={d.favorites}
          >
            <Heart size={20} />
          </Link>
          <Link
            className={
              me
                ? "avatar-link"
                : "button button-secondary button-small desktop-login"
            }
            href={`/${locale}/${me ? "profile" : "login"}`}
            aria-label={me ? d.profile : d.login}
          >
            {me ? (
              me.user.name?.slice(0, 1).toUpperCase()
            ) : (
              <>
                {d.login}
                <ArrowUpRight size={15} />
              </>
            )}
          </Link>
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="mobile-menu-trigger"
                aria-label={d.menu}
              >
                <Menu size={23} />
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="dialog-overlay" />
              <Dialog.Content className="nav-drawer">
                <div className="drawer-heading">
                  <Dialog.Title className="brand">KITAPHANA.</Dialog.Title>
                  <Dialog.Close asChild>
                    <Button variant="ghost" size="icon" aria-label={d.close}>
                      <X />
                    </Button>
                  </Dialog.Close>
                </div>
                <Dialog.Description className="sr-only">
                  {d.menu}
                </Dialog.Description>
                <nav className="drawer-nav">
                  {nav}
                  <Link
                    href={`/${locale}/collections/kazakh-literature`}
                    onClick={() => setOpen(false)}
                  >
                    {libraryMessages(locale).kazakhTitle}
                  </Link>
                  <Link
                    href={`/${locale}/library`}
                    onClick={() => setOpen(false)}
                  >
                    {d.library}
                  </Link>
                  <Link
                    href={`/${locale}/${me ? "profile" : "login"}`}
                    onClick={() => setOpen(false)}
                  >
                    {me ? d.profile : d.login}
                  </Link>
                </nav>
                <LanguageSelect locale={locale} />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        </div>
      </div>
    </header>
  );
}
