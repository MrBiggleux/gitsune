/**
 * Raccourcis clavier affichés selon le système : symboles sur macOS (⌘⇧O, comme les
 * menus d'Apple), noms de touches sous Windows et Linux (Ctrl+Maj+O, traduits).
 * Les raccourcis eux-mêmes acceptent Ctrl et ⌘ (voir hooks/useShortcuts.ts).
 */
import type { Translate } from '../i18n';

export const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad|iPod/i.test(
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ??
      navigator.platform ??
      navigator.userAgent,
  );

export interface Combo {
  /** Ctrl (Windows, Linux) ou ⌘ (macOS). */
  mod?: boolean;
  shift?: boolean;
  alt?: boolean;
  key: string;
}

/** Touches nommées : symbole macOS et clé de traduction (`layout.keys.*`) ailleurs. */
const NAMED: Record<
  string,
  { mac: string; key: 'enter' | 'tab' | 'escape' | 'pageUp' | 'pageDown' | 'space' }
> = {
  Enter: { mac: '↩', key: 'enter' },
  Tab: { mac: '⇥', key: 'tab' },
  Escape: { mac: '⎋', key: 'escape' },
  PageUp: { mac: '⇞', key: 'pageUp' },
  PageDown: { mac: '⇟', key: 'pageDown' },
  Space: { mac: '␣', key: 'space' },
};

/** Touches d'un raccourci, une par une (pour des `<kbd>` séparés). */
export function comboKeys(combo: Combo, t: Translate, mac = isMac): string[] {
  const named = NAMED[combo.key];
  if (mac) {
    return [
      ...(combo.mod ? ['⌘'] : []),
      ...(combo.alt ? ['⌥'] : []),
      ...(combo.shift ? ['⇧'] : []),
      named?.mac ?? combo.key.toUpperCase(),
    ];
  }
  return [
    ...(combo.mod ? [t('layout.keys.ctrl')] : []),
    ...(combo.alt ? [t('layout.keys.alt')] : []),
    ...(combo.shift ? [t('layout.keys.shift')] : []),
    named ? t(`layout.keys.${named.key}`) : combo.key.toUpperCase(),
  ];
}

/** Raccourci en texte : « ⌘⇧O » sur macOS, « Ctrl+Maj+O » ailleurs. */
export const formatShortcut = (combo: Combo, t: Translate, mac = isMac) =>
  comboKeys(combo, t, mac).join(mac ? '' : '+');

export interface ShortcutDef {
  combo: Combo;
  /** Seconde touche du même geste, dans l'autre sens (Pg suiv après Pg préc…). */
  also?: Combo;
  /** Variante macOS. */
  mac?: Combo;
}

/**
 * Raccourcis de Gitsune, par nom : table des Réglages (À propos) et de l'aide, et
 * `{key:nom}` dans les textes de l'aide. `also` : seconde touche du même geste (sens
 * inverse) ; `mac` : variante macOS. Libellés : `dialogs.settings.shortcut.<nom>`.
 * Les gestionnaires restent dans `hooks/useShortcuts.ts`, `RepoView`, `DiffView`…
 */
const DEFS = {
  palette: { combo: { mod: true, key: 'K' } },
  quickOpen: { combo: { mod: true, key: 'T' } },
  open: { combo: { mod: true, key: 'O' } },
  clone: { combo: { mod: true, shift: true, key: 'O' } },
  close: { combo: { mod: true, key: 'W' } },
  next: { combo: { mod: true, key: 'Tab' } },
  goto: { combo: { mod: true, key: '1…9' } },
  moveTab: {
    combo: { mod: true, shift: true, key: 'PageUp' },
    also: { mod: true, shift: true, key: 'PageDown' },
  },
  home: { combo: { mod: true, shift: true, key: 'H' } },
  settings: { combo: { mod: true, key: ',' } },
  // Taille de l'interface (Réglages › Apparence) : comme le zoom des navigateurs.
  zoomIn: { combo: { mod: true, key: '+' }, also: { mod: true, key: '−' } },
  zoomReset: { combo: { mod: true, key: '0' } },
  help: { combo: { key: 'F1' }, mac: { mod: true, shift: true, key: '?' } },
  terminal: { combo: { mod: true, shift: true, key: 'T' } },
  changes: { combo: { mod: true, shift: true, key: 'M' } },
  sidebar: { combo: { mod: true, key: 'B' } },
  details: { combo: { mod: true, alt: true, key: 'B' } },
  assistant: { combo: { mod: true, shift: true, key: 'A' } },
  commit: { combo: { mod: true, key: 'Enter' } },
  searchNext: { combo: { key: 'Enter' }, also: { shift: true, key: 'Enter' } },
  find: { combo: { mod: true, key: 'F' } },
  findNext: { combo: { key: 'F3' }, also: { shift: true, key: 'F3' } },
  diffChange: { combo: { alt: true, key: '↓' }, also: { alt: true, key: '↑' } },
  diffFile: {
    combo: { alt: true, shift: true, key: '↓' },
    also: { alt: true, shift: true, key: '↑' },
  },
  diffBack: { combo: { key: 'Escape' } },
  // Éditeur de code (hooks globaux). Propositions : voir `isCompletionKey`.
  editorComplete: { combo: { mod: true, key: 'Space' }, mac: { alt: true, key: 'I' } },
  editorSave: { combo: { mod: true, key: 'S' } },
} satisfies Record<string, ShortcutDef>;

export type ShortcutName = keyof typeof DEFS;
export const SHORTCUTS: Record<ShortcutName, ShortcutDef> = DEFS;

/** Touches d'un raccourci nommé sur ce système (variante macOS comprise). */
export function comboOf(name: ShortcutName, mac = isMac): Combo {
  const def = SHORTCUTS[name];
  return (mac && def.mac) || def.combo;
}

/** Raccourci nommé en texte (« F1 », « ⌘⇧? », « Alt+↓ / Alt+↑ »). */
export function shortcutText(name: ShortcutName, t: Translate, mac = isMac): string {
  const def = SHORTCUTS[name];
  const main = formatShortcut(comboOf(name, mac), t, mac);
  return def.also ? `${main} / ${formatShortcut(def.also, t, mac)}` : main;
}

/** F1 (ou ⌘⇧? sur macOS, la touche d'aide des menus d'Apple) : ouvre l'aide. */
export const isHelpKey = (e: KeyboardEvent) =>
  e.key === 'F1' || (e.metaKey && e.shiftKey && (e.key === '?' || e.key === '/'));

/** Touches lues dans un évènement clavier (sous-ensemble de `KeyboardEvent`). */
type KeyInput = Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>;

/**
 * Propositions de l'éditeur de code : Ctrl+Espace partout (aussi ⌃Espace sur macOS, si le
 * système ne s'en sert pas pour changer de clavier), et ⌥I sur macOS. Reconnu à la touche
 * physique (`code`) : sur un Mac, ⌥I est une touche morte (« ˆ ») dont le caractère
 * produit n'est pas « i », et CodeMirror, qui lit ce caractère, ne la reconnaissait pas.
 */
export function isCompletionKey(e: KeyInput, mac = isMac): boolean {
  if (e.shiftKey || e.metaKey) return false;
  if (e.code === 'Space') return e.ctrlKey && !e.altKey;
  return mac && e.code === 'KeyI' && e.altKey && !e.ctrlKey;
}
