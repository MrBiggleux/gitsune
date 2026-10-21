// Thèmes de l'application : la liste ; les couleurs sont dans styles/themes.css.

export type ThemeKind = 'light' | 'dark';

export interface ThemeInfo {
  id: string;
  kind: ThemeKind;
  name: string;
}

export const THEMES: ThemeInfo[] = [
  { id: 'gitsune-dark', kind: 'dark', name: 'Gitsune sombre' },
  { id: 'darcula', kind: 'dark', name: 'Darcula' },
  { id: 'one-dark', kind: 'dark', name: 'One Dark' },
  { id: 'nord', kind: 'dark', name: 'Nord' },
  { id: 'solarized-dark', kind: 'dark', name: 'Solarized sombre' },
  { id: 'github-dark', kind: 'dark', name: 'GitHub sombre' },
  { id: 'gitsune-light', kind: 'light', name: 'Gitsune clair' },
  { id: 'intellij-light', kind: 'light', name: 'IntelliJ clair' },
  { id: 'github-light', kind: 'light', name: 'GitHub clair' },
  { id: 'solarized-light', kind: 'light', name: 'Solarized clair' },
];

export const DEFAULT_THEMES: Record<ThemeKind, string> = {
  dark: 'gitsune-dark',
  light: 'gitsune-light',
};

/** Thème de cette famille : celui choisi s'il existe (et est de la bonne famille). */
export function themeFor(kind: ThemeKind, id: string | undefined) {
  const theme = THEMES.find((t) => t.id === id);
  return theme?.kind === kind ? theme.id : DEFAULT_THEMES[kind];
}
