import { useCallback, useState } from "react";

const KEY = "sb-theme";
const CANVAS = { dark: "#04061f", light: "#f6f7ff" };
export type Theme = keyof typeof CANVAS;

/** Dark is the default, as on the branch site; a saved choice wins. */
function savedTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme: Theme = savedTheme()) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", CANVAS[theme]);
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(savedTheme);
  const toggle = useCallback(() => {
    const next = theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* The choice still applies until the page is reloaded. */
    }
    applyTheme(next);
    setTheme(next);
  }, [theme]);
  return { theme, toggle };
}
