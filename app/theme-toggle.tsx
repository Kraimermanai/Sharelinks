"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import {
  DEFAULT_THEME,
  THEME_STORAGE_KEY,
  resolveTheme,
  themeToggleLabel,
  type ThemeName,
} from "@/lib/theme";

function subscribe(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  window.addEventListener("sharelinks-theme", onStoreChange);
  return () => {
    window.removeEventListener("storage", onStoreChange);
    window.removeEventListener("sharelinks-theme", onStoreChange);
  };
}

function getThemeSnapshot(): ThemeName {
  return resolveTheme(document.documentElement.getAttribute("data-theme"));
}

function getServerThemeSnapshot(): ThemeName {
  return DEFAULT_THEME;
}

export function ThemeSync() {
  useLayoutEffect(() => {
    const stored = resolveTheme(localStorage.getItem(THEME_STORAGE_KEY));
    document.documentElement.setAttribute("data-theme", stored);
  }, []);
  return null;
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(
    subscribe,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );

  function toggle() {
    const next: ThemeName = theme === "dark" ? "light" : "dark";
    localStorage.setItem(THEME_STORAGE_KEY, next);
    document.documentElement.setAttribute("data-theme", next);
    window.dispatchEvent(new Event("sharelinks-theme"));
  }

  return (
    <button
      type="button"
      className="sl-btn"
      aria-label={themeToggleLabel(theme)}
      aria-pressed={theme === "light"}
      onClick={toggle}
    >
      {theme === "dark" ? "Ljust" : "Mörkt"}
    </button>
  );
}
