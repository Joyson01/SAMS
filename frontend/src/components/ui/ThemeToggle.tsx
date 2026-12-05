import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { IconButton } from './IconButton';

export function initializeTheme() {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem('attedel-theme');
  } catch {
    /* Storage may be disabled. */
  }
  const dark = saved !== 'light';
  document.documentElement.classList.toggle('dark', dark);
  return dark;
}

function subscribe(listener: () => void) {
  window.addEventListener('theme-changed', listener);
  return () => window.removeEventListener('theme-changed', listener);
}

export function ThemeToggle() {
  const dark = useSyncExternalStore(subscribe, () =>
    document.documentElement.classList.contains('dark'),
  );
  return (
    <IconButton
      label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={() => {
        document.documentElement.classList.toggle('dark', !dark);
        try {
          localStorage.setItem('attedel-theme', dark ? 'light' : 'dark');
        } catch {
          /* Theme still works without persistence. */
        }
        window.dispatchEvent(new Event('theme-changed'));
      }}
    >
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </IconButton>
  );
}
