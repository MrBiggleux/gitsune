import { useCallback } from 'react';
import { useT } from '../../i18n';
import { isMac, SHORTCUTS, shortcutText, type ShortcutName } from '../../lib/shortcuts';

/**
 * Raccourcis repris dans les textes de l'aide (`{key:palette}` → Ctrl+K, ou ⌘K sur macOS),
 * et `{key:mod}` pour la touche de commande seule.
 *
 * Astuce React : `useCallback` garde la même fonction tant que la langue ne change pas ;
 * les composants qui la reçoivent ne se redessinent pas pour rien.
 */
export function useShortcutNames() {
  const t = useT();
  return useCallback(
    (name: string) => {
      if (name === 'mod') return isMac ? '⌘' : t('layout.keys.ctrl');
      return name in SHORTCUTS ? shortcutText(name as ShortcutName, t) : undefined;
    },
    [t],
  );
}
