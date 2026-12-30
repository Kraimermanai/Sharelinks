"use client";

import { useLayoutEffect, useSyncExternalStore } from "react";
import {
  DEFAULT_THEME,
  readStoredTheme,
  resolveTheme,
  themeToggleLabel,
  writeStoredTheme,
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
    const stored = readStoredTheme();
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
    writeStoredTheme(next);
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
