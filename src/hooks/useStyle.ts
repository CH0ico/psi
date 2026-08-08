import { useState, useCallback } from 'react';

export type StyleTheme = 'dark' | 'light';

const STORAGE_KEY = 'app-style';
const THEME_CLASS_PREFIX = 'theme-';

const THEMES: StyleTheme[] = ['dark', 'light'];

const LEGACY_THEME_MAP: Record<string, StyleTheme> = {
  neubrutalism: 'dark',
  claude: 'light',
  apple: 'light',
};

function getInitialTheme(): StyleTheme {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored && THEMES.includes(stored as StyleTheme)) {
      return stored as StyleTheme;
    }
    if (stored && LEGACY_THEME_MAP[stored]) {
      return LEGACY_THEME_MAP[stored];
    }
  } catch {
    // localStorage unavailable
  }
  return 'dark';
}

function applyThemeClass(theme: StyleTheme) {
  const root = document.documentElement;
  root.classList.remove(...THEMES.map((t) => `${THEME_CLASS_PREFIX}${t}`));
  root.classList.add(`${THEME_CLASS_PREFIX}${theme}`);
  root.setAttribute('data-theme', theme);

  console.log(
    `%c[Theme] %c${theme} %c| bg=%c${getComputedStyle(root).getPropertyValue('--color-bg-primary').trim()}%c | accent=%c${getComputedStyle(root).getPropertyValue('--color-accent').trim()}`,
    'color: #888', 'font-weight: bold; color: #fff', 'color: #888',
    'background: #333; color: #eee; padding: 0 4px; border-radius: 2px', '',
    'background: #333; color: #eee; padding: 0 4px; border-radius: 2px', ''
  );
}

export function useStyle() {
  const [style, setStyleState] = useState<StyleTheme>(getInitialTheme);

  const setStyle = useCallback((theme: StyleTheme) => {
    console.log(`%c[Theme] switching to %c${theme}`, 'color: #888', 'font-weight: bold; color: #34d399');
    applyThemeClass(theme);
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // localStorage unavailable
    }
    setStyleState(theme);
  }, []);

  return { style, setStyle };
}

/**
 * Call this once before React renders to avoid FOUC.
 * Reads from localStorage and sets the initial <html> class.
 */
export function initStyle() {
  const theme = getInitialTheme();
  applyThemeClass(theme);
  return theme;
}
