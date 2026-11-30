import { Eye, EyeOff, Shield, ShieldAlert } from 'lucide-react';
import { useT } from '../../i18n';
import { isWindows } from '../../lib/platform';
import type { ScriptOptions } from '../../lib/types';

/**
 * Options d'un script ou d'une commande, en deux boutons à bascule : masquer du menu
 * Commandes (et de la palette), exécuter en administrateur (invite UAC sous Windows, `sudo`
 * ailleurs). Astuce React : `aria-pressed` dit aux lecteurs d'écran qu'un bouton est une
 * bascule et s'il est enfoncé ; la classe `active` le montre aux yeux.
 */
export function RunOptions({
  hidden = false,
  admin = false,
  disabled,
  onChange,
}: ScriptOptions & { disabled?: boolean; onChange: (patch: ScriptOptions) => void }) {
  const t = useT();
  const adminTitle = isWindows
    ? t(admin ? 'run.options.adminOff' : 'run.options.admin')
    : t(admin ? 'run.options.sudoOff' : 'run.options.sudo');
  return (
    <span className="run-options">
      <button
        type="button"
        className={`icon-btn small${hidden ? ' active' : ''}`}
        aria-pressed={hidden}
        title={t(hidden ? 'run.options.show' : 'run.options.hide')}
        disabled={disabled}
        onClick={() => onChange({ hidden: !hidden })}
      >
        {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
      </button>
      <button
        type="button"
        className={`icon-btn small${admin ? ' active' : ''}`}
        aria-pressed={admin}
        title={adminTitle}
        disabled={disabled}
        onClick={() => onChange({ admin: !admin })}
      >
        {admin ? <ShieldAlert size={14} /> : <Shield size={14} />}
      </button>
    </span>
  );
}
