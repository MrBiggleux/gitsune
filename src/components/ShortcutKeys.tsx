import { useT } from '../i18n';
import { comboKeys, comboOf, SHORTCUTS, type ShortcutName } from '../lib/shortcuts';
import { Kbd } from './ui';

/**
 * Touches d'un raccourci nommé (`lib/shortcuts.ts`), une `<kbd>` par touche, puis sa
 * variante inverse éventuelle (« Alt+↓ / Alt+↑ »). Réglages › À propos et aide.
 */
export function ShortcutKeys({ name }: { name: ShortcutName }) {
  const t = useT();
  const def = SHORTCUTS[name];
  const combos = [comboOf(name), ...(def.also ? [def.also] : [])];
  return (
    <span className="shortcut-keys">
      {combos.map((combo, i) => (
        <span key={i} className="shortcut-combo">
          {i > 0 && <span className="faint">/</span>}
          {comboKeys(combo, t).map((key, j) => (
            <Kbd key={j}>{key}</Kbd>
          ))}
        </span>
      ))}
    </span>
  );
}
