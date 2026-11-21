import { Play } from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { isWindows } from '../../lib/platform';
import { runPackageScript } from '../../lib/run';
import { commandsFor, useRun } from '../../store/run';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { Select } from '../Select';
import { Setting, Spinner } from '../ui';
import { scriptProfileOptions } from '../repo/runMenus';
import { CommandsEditor } from './CommandsEditor';

/** Choix « shell par défaut » des scripts : aucun profil ne porte cet identifiant. */
const DEFAULT_SHELL = '@default';

/**
 * Paramètres du dépôt › Commandes : scripts du package.json (et le terminal où ils
 * s'exécutent), commandes personnalisées propres au dépôt.
 */
export function RepoCommandsSection({ path }: { path: string }) {
  const t = useT();
  const package_ = useRun((s) => s.packages[path]);
  const profiles = useRun((s) => s.profiles);
  const commands = useRun((s) => s.commands);
  const scriptProfile = useSettings((s) => s.scriptProfiles[path] ?? '');
  const shared = commandsFor(commands, path).filter((c) => !c.repo).length;

  useEffect(() => {
    void useRun.getState().loadPackage(path);
    void useRun
      .getState()
      .loadProfiles()
      .catch(() => undefined);
  }, [path]);

  const setScriptProfile = (value: string) => {
    const scriptProfiles = { ...useSettings.getState().scriptProfiles };
    if (value) scriptProfiles[path] = value;
    else delete scriptProfiles[path];
    useSettings.getState().set({ scriptProfiles });
  };

  const options = scriptProfileOptions(profiles, t, t('run.repo.likeTerminal'));
  // Après « Comme le terminal » : le shell par défaut, même si le terminal choisi est autre.
  options.splice(1, 0, {
    value: DEFAULT_SHELL,
    label: t('run.defaultShell'),
    hint: isWindows ? 'PowerShell' : 'sh',
  });

  return (
    <div className="settings-section">
      <h3>{t('run.repo.scriptsTitle')}</h3>
      {package_ === undefined ? (
        <Spinner />
      ) : package_ === null || package_.scripts.length === 0 ? (
        <p className="section-desc">{t('run.repo.noPackage')}</p>
      ) : (
        <>
          <p className="section-desc">{t('run.repo.scriptsDesc', { manager: package_.manager })}</p>
          <Setting title={t('run.repo.scriptProfile')} desc={t('run.repo.scriptProfileDesc')}>
            <Select
              value={scriptProfile}
              options={options}
              onChange={setScriptProfile}
              aria-label={t('run.repo.scriptProfile')}
            />
          </Setting>
          <div className="package-scripts">
            {package_.scripts.map((s) => (
              <div key={s.name} className="package-script">
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('run.editor.run')}
                  onClick={() => void runPackageScript(path, s.name)}
                >
                  <Play size={14} />
                </button>
                <span className="package-script-name mono">{s.name}</span>
                <span className="package-script-command mono" title={s.command}>
                  {s.command}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      <h3>{t('run.repo.commandsTitle')}</h3>
      <p className="section-desc">{t('run.repo.commandsDesc')}</p>
      <CommandsEditor repo={path} />
      <p className="desc commands-shared">
        {t('run.repo.shared', { count: shared })}{' '}
        <button
          type="button"
          className="link-btn"
          onClick={() => useUi.getState().open({ kind: 'settings', section: 'terminal' })}
        >
          {t('run.repo.sharedLink')}
        </button>
      </p>
    </div>
  );
}
