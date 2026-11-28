import { useLayoutEffect, useState } from 'react';

type Theme = 'system' | 'light' | 'dark';
const storageKey = 'outgoing-mail-theme';

function readTheme(): Theme {
  try {
    const value = localStorage.getItem(storageKey);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    // The theme still works in this tab when storage is unavailable.
  }
  return 'system';
}

export function ThemeSelector() {
  const [theme, setTheme] = useState<Theme>(readTheme);

  useLayoutEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === 'system' ? (system.matches ? 'dark' : 'light') : theme;
    };
    apply();
    if (theme === 'system') {
      system.addEventListener('change', apply);
      return () => system.removeEventListener('change', apply);
    }
  }, [theme]);

  function selectTheme(next: Theme) {
    setTheme(next);
    try {
      localStorage.setItem(storageKey, next);
    } catch {
      // A blocked write does not prevent changing the current theme.
    }
  }

  return <div className="theme-selector">
    <label htmlFor="color-theme">Тема</label>
    <select id="color-theme" value={theme} onChange={(event) => selectTheme(event.target.value as Theme)}>
      <option value="system">Как в системе</option>
      <option value="light">Светлая</option>
      <option value="dark">Тёмная</option>
    </select>
  </div>;
}
