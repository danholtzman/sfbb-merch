"use client";
import { useSyncExternalStore } from "react";
import { THEME_STORAGE_KEY, type Theme } from "./theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";
const CHANGE_EVENT = "sfbb:themechange";
const systemTheme = (): Theme => window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
const savedTheme = (): Theme | null => { const value = document.documentElement.dataset.theme; return value === "light" || value === "dark" ? value : null; };
const currentTheme = (): Theme => savedTheme() ?? systemTheme();

function subscribe(onChange: () => void) {
  const media = window.matchMedia(DARK_QUERY);
  // Another tab's choice applies here too.
  const onStorage = (event: StorageEvent) => { if (event.key === THEME_STORAGE_KEY) { applyTheme(event.newValue === "light" || event.newValue === "dark" ? event.newValue : null, false); } };
  media.addEventListener("change", onChange); window.addEventListener(CHANGE_EVENT, onChange); window.addEventListener("storage", onStorage);
  return () => { media.removeEventListener("change", onChange); window.removeEventListener(CHANGE_EVENT, onChange); window.removeEventListener("storage", onStorage); };
}

function applyTheme(theme: Theme | null, persist = true) {
  if (theme) document.documentElement.dataset.theme = theme; else delete document.documentElement.dataset.theme;
  if (persist) try { if (theme) localStorage.setItem(THEME_STORAGE_KEY, theme); else localStorage.removeItem(THEME_STORAGE_KEY); } catch { /* Storage may be disabled; the choice still applies to this page. */ }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function ThemeToggle({ className = "" }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => "light" as Theme);
  const next: Theme = theme === "dark" ? "light" : "dark";
  // Picking the device's own appearance clears the saved choice, so the site follows the device again.
  const toggle = () => applyTheme(next === systemTheme() ? null : next);
  return <button type="button" className={`theme-toggle ${className}`.trim()} onClick={toggle} aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}>
    {theme === "dark"
      ? <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
      : <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>}
  </button>;
}
