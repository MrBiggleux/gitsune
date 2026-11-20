import { useEffect } from 'react';
import { toggleQuickOpen } from '../components/TabStrip';
import { openRepoFolder, openTerminal } from '../lib/open';
import { useRenderEnv } from '../lib/renderMode';
import { isHelpKey } from '../lib/shortcuts';
import { nextUiScale, useSettings } from '../store/settings';
import { useHelp } from '../store/help';
import { useTabs } from '../store/tabs';
import { useUi } from '../store/ui';

/** Taille de l'interface au palier suivant ou précédent (depuis celle du système, le cas échéant). */
function zoom(dir: 1 | -1) {
  const { uiScale, set } = useSettings.getState();
  const current =
    uiScale === 'system' ? Math.round(useRenderEnv.getState().textScale * 100) : uiScale;
  set({ uiScale: nextUiScale(current, dir) });
}

/** Raccourcis globaux (Ctrl ou ⌘, et F1 pour l'aide ; liste dans lib/shortcuts.ts). */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Aide (F1, ⌘⇧? sur macOS) : ouverte ou refermée, même par-dessus une fenêtre.
      if (isHelpKey(e)) {
        e.preventDefault();
        const help = useHelp.getState();
        return help.open ? help.close() : help.show();
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      // Aide ouverte : les raccourcis de l'application attendent sa fermeture.
      if (useHelp.getState().open) return;
      const tabs = useTabs.getState();
      const ui = useUi.getState();
      const key = e.key.toLowerCase();
      let handled = true;
      if (key === 'k' || (key === 'p' && e.shiftKey)) ui.setPalette(!ui.palette);
      else if (key === 't' && e.shiftKey) {
        // Ctrl+Maj+T : terminal dans le dépôt de l'onglet actif.
        const active = tabs.tabs.find((tab) => tab.id === tabs.activeId);
        if (active) void openTerminal(active.path);
      } else if (key === 't') toggleQuickOpen();
      else if (key === 'tab') tabs.cycle(e.shiftKey ? -1 : 1);
      else if (e.shiftKey && (key === 'pageup' || key === 'pagedown')) {
        // Ctrl+Maj+Page préc. / suiv. : déplace l'onglet actif (comme les navigateurs).
        if (tabs.activeId !== null) tabs.shift(tabs.activeId, key === 'pageup' ? -1 : 1);
      } else if (key === 'w' && tabs.activeId !== null) tabs.close(tabs.activeId);
      else if (key === 'o' && e.shiftKey) ui.open({ kind: 'clone' });
      else if (key === 'o') void openRepoFolder();
      else if (key === ',') ui.open({ kind: 'settings' });
      // Taille de l'interface : Ctrl+ / Ctrl− par paliers, Ctrl+0 pour 100 %. Lu aussi à la
      // touche physique (pavé numérique, claviers où « 0 » demande Maj, comme l'AZERTY).
      else if (key === '+' || key === '=' || e.code === 'NumpadAdd') zoom(1);
      else if (key === '-' || key === '_' || e.code === 'NumpadSubtract') zoom(-1);
      else if (key === '0' || e.code === 'Digit0' || e.code === 'Numpad0')
        useSettings.getState().set({ uiScale: 100 });
      else if (key === 'h' && e.shiftKey) tabs.activate(null);
      else if (/^[1-9]$/.test(key)) {
        // Ctrl+1…8 : n-ième onglet ; Ctrl+9 : le dernier (comme les navigateurs).
        const n = Number(key);
        const target = n === 9 ? tabs.tabs.at(-1) : tabs.tabs[n - 1];
        if (target) tabs.open(target.path);
      } else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
