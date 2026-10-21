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
  { mac: string; key: 'enter' | 'tab' | 'escape' | 'pageUp' | 'pageDown' }
> = {
  Enter: { mac: '↩', key: 'enter' },
  Tab: { mac: '⇥', key: 'tab' },
  Escape: { mac: '⎋', key: 'escape' },
  PageUp: { mac: '⇞', key: 'pageUp' },
  PageDown: { mac: '⇟', key: 'pageDown' },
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
