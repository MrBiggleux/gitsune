import { SquareTerminal } from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { isWindows } from '../../lib/platform';
import { isMac } from '../../lib/shortcuts';
import { ensureTerminal } from '../../lib/programs';
import { profileLabel } from '../../lib/run';
import { useRun } from '../../store/run';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { Select, type SelectItem } from '../Select';
import { profileIcon } from '../repo/runMenus';
import { Setting } from '../ui';
import { CommandsEditor } from './CommandsEditor';

/**
 * Réglages › Terminal : terminal ouvert par le bouton et le raccourci (profil détecté, ou
 * terminal par défaut et sa commande), commandes personnalisées de tous les dépôts.
 */
export function TerminalSettings() {
  const t = useT();
  const profiles = useRun((s) => s.profiles);
  const terminalProfile = useSettings((s) => s.terminalProfile);
  const terminalCommand = useSettings((s) => s.terminalCommand);
  const set = useSettings((s) => s.set);

  useEffect(() => {
    void useRun
      .getState()
      .loadProfiles()
      .catch(() => undefined);
  }, []);

  const options: SelectItem<string>[] = [
    { value: '', label: t('run.defaultTerminal'), icon: <SquareTerminal size={14} /> },
    ...(profiles?.length ? ['-' as const] : []),
    ...(profiles ?? []).map((p) => ({
      value: p.id,
      label: profileLabel(p, t),
      icon: profileIcon(p, 14),
    })),
  ];
  // Profil choisi qui n'est plus installé (Visual Studio désinstallé…).
  const missing =
    !!terminalProfile && !!profiles && !profiles.some((p) => p.id === terminalProfile);

  return (
    <div className="settings-section">
      <h3>{t('dialogs.settings.terminal')}</h3>
      <Setting title={t('run.settings.profile')} desc={t('run.settings.profileDesc')}>
        <Select
          value={terminalProfile}
          options={options}
          onChange={(value) => set({ terminalProfile: value })}
          placeholder={t('run.settings.missing')}
          aria-label={t('run.settings.profile')}
        />
      </Setting>
      {missing && <p className="desc warn-text">{t('run.settings.missingDesc')}</p>}
      {!terminalProfile && (
        <div className="setting column">
          <div>
            <div>{t('dialogs.settings.terminalCommand')}</div>
            <div className="desc">{t('dialogs.settings.terminalCommandDesc')}</div>
          </div>
          <input
            className="input mono"
            value={terminalCommand}
            spellCheck={false}
            onChange={(e) => set({ terminalCommand: e.target.value })}
            // Commande saisie : approuvée tout de suite (confirmation du système), le moteur
            // ne lance que celle-là.
            onBlur={() =>
              void ensureTerminal(terminalCommand).then(
                (ok) =>
                  ok ||
                  notify.error(t('repo.toolbar.terminalFailed'), {
                    code: 'programNotApproved',
                    subject: terminalCommand.trim(),
                  }),
                (e) => notify.error(t('repo.toolbar.terminalFailed'), e),
              )
            }
            placeholder={t(
              isWindows
                ? 'dialogs.settings.terminalAutoWindows'
                : isMac
                  ? 'dialogs.settings.terminalAutoMac'
                  : 'dialogs.settings.terminalAutoLinux',
            )}
          />
        </div>
      )}
      <h3>{t('run.settings.commandsTitle')}</h3>
      <p className="section-desc">{t('run.settings.commandsDesc')}</p>
      <CommandsEditor repo={null} />
    </div>
  );
}
