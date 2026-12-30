export const THEME_STORAGE_KEY = "sharelinks-theme";
export const DEFAULT_THEME = "dark";

export type ThemeName = "dark" | "light";

export function isThemeName(value: string | null | undefined): value is ThemeName {
  return value === "dark" || value === "light";
}

export function resolveTheme(stored: string | null | undefined): ThemeName {
  return isThemeName(stored) ? stored : DEFAULT_THEME;
}

export function themeToggleLabel(theme: ThemeName): string {
  return theme === "dark" ? "Byt till ljust läge" : "Byt till mörkt läge";
}

export function readStoredTheme(): ThemeName {
  try {
    return resolveTheme(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

export function writeStoredTheme(theme: ThemeName): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private mode or blocked storage: keep the in-memory theme only.
  }
}

export const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark")t="${DEFAULT_THEME}";document.documentElement.setAttribute("data-theme",t);}catch(e){document.documentElement.setAttribute("data-theme","${DEFAULT_THEME}");}})();`;
