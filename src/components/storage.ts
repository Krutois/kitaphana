"use client";
import { useSyncExternalStore } from "react";
const memory = new Map<string, string>();
export function readPreference(key: string, fallback: string) {
  if (memory.has(key)) return memory.get(key)!;
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
export function savePreference(key: string, value: string) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Preferences remain usable for this page when storage is unavailable. */
  }
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event("kitaphana-preferences"));
}
function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener("kitaphana-preferences", listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("kitaphana-preferences", listener);
  };
}
export function usePreference(key: string, fallback: string) {
  return useSyncExternalStore(
    subscribe,
    () => readPreference(key, fallback),
    () => fallback,
  );
}
