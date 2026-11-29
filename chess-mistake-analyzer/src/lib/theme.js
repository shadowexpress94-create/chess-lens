// Light/dark theme and board colours. Both are remembered in the browser and applied straight away,
// so a refresh never flashes the wrong theme. Pages read them through the use* hooks.

import { useSyncExternalStore } from "react";

const THEME_KEY = "chesslens_theme";
const BOARD_KEY = "chesslens_board_theme";

export const BOARD_THEMES = {
  slate: { name: "Slate", light: "#E8EAEF", dark: "#6D7C93" },
  sage: { name: "Sage", light: "#EBECD0", dark: "#739552" },
};

function read(key, fallback, allowed) {
  try {
    const v = localStorage.getItem(key);
    return allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private window or storage blocked: the choice still applies until refresh */
  }
}

let theme = read(THEME_KEY, "light", ["light", "dark"]);
let boardTheme = read(BOARD_KEY, "slate", Object.keys(BOARD_THEMES));
const listeners = new Set();

function applyTheme() {
  if (typeof document !== "undefined") document.documentElement.classList.toggle("dark", theme === "dark");
}
applyTheme();

const emit = () => listeners.forEach((l) => l());
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function setTheme(next) {
  theme = next === "dark" ? "dark" : "light";
  write(THEME_KEY, theme);
  applyTheme();
  emit();
}
export const toggleTheme = () => setTheme(theme === "dark" ? "light" : "dark");

export function setBoardTheme(next) {
  if (!BOARD_THEMES[next]) return;
  boardTheme = next;
  write(BOARD_KEY, next);
  emit();
}
export const toggleBoardTheme = () => setBoardTheme(boardTheme === "slate" ? "sage" : "slate");

export const useTheme = () => useSyncExternalStore(subscribe, () => theme);
export const useBoardTheme = () => useSyncExternalStore(subscribe, () => boardTheme);
