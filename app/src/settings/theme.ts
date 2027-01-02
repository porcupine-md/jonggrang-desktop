// Appearance setting: Dark (default, tokens.md primary look) / Light / System,
// persisted in NSH Storage and applied with setColorScheme.
import { setColorScheme, signal, Storage } from "nsh";

export type ThemeChoice = "dark" | "light" | "system";

export const THEME_CHOICES: { id: ThemeChoice; label: string }[] = [
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
  { id: "system", label: "System" },
];

/** Storage key of the appearance choice. */
export const THEME_STORAGE_KEY = "jonggrang.theme";
export const DEFAULT_THEME: ThemeChoice = "dark";

export function isThemeChoice(v: unknown): v is ThemeChoice {
  return v === "dark" || v === "light" || v === "system";
}

/** The current choice (reactive). */
export const themeChoice = signal<ThemeChoice>(DEFAULT_THEME);

let started: Promise<void> | undefined;
let userPicked = false;

/**
 * Applies the default (dark) at once, then the stored choice once Storage
 * answers. Idempotent: later calls return the same promise.
 */
export function initTheme(): Promise<void> {
  if (started) return started;
  setColorScheme(themeChoice());
  started = Storage.getItem(THEME_STORAGE_KEY).then(
    (v) => {
      // A pick made while the read was pending wins over the stored value.
      if (!userPicked && isThemeChoice(v)) applyTheme(v);
    },
    () => undefined,
  );
  return started;
}

function applyTheme(choice: ThemeChoice) {
  themeChoice.set(choice);
  setColorScheme(choice);
}

/** Sets and persists the choice. Resolves once it is stored. */
export function setThemeChoice(choice: ThemeChoice): Promise<void> {
  userPicked = true;
  applyTheme(choice);
  return Storage.setItem(THEME_STORAGE_KEY, choice).catch(() => undefined);
}
