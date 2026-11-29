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

  return <div className="theme-selector" role="group" aria-label="Тема интерфейса">
    {modes.map(({ value, label, icon }) => (
      <button key={value} type="button" aria-label={label} title={label}
        aria-pressed={theme === value} onClick={() => selectTheme(value)}>
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
          strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          {icon}
        </svg>
      </button>
    ))}
  </div>;
}

const modes = [
  {
    value: 'light', label: 'Светлая тема',
    icon: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19" /></>,
  },
  {
    value: 'dark', label: 'Тёмная тема',
    icon: <path d="M21 13.1A9 9 0 0 1 10.9 3 9 9 0 1 0 21 13.1Z" />,
  },
  {
    value: 'system', label: 'Как в системе',
    icon: <><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M12 17v4m-4 0h8" /></>,
  },
] as const;
