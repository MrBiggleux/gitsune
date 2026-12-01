import { FileTerminal, Package, Play } from 'lucide-react';
import { useEffect, useMemo, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { isWindows } from '../../lib/platform';
import {
  autoRunnerFor,
  packageScriptKey,
  profileName,
  runPackageScript,
  runScriptFile,
  runsScripts,
  SCRIPT_RUNNERS,
  scriptFileKey,
  scriptProfileFor,
  setScriptOptions,
} from '../../lib/run';
import type { PackageScripts, ScriptKind, ScriptScan, TerminalProfile } from '../../lib/types';
import { commandsFor, useRun } from '../../store/run';
import { DEFAULT_SCRIPT_SCAN, useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { Select, type SelectItem } from '../Select';
import { Setting, Spinner, Switch } from '../ui';
import { folderLabel, profileIcon, scriptFileIcon, scriptProfileOptions } from '../repo/runMenus';
import { CommandsEditor } from './CommandsEditor';
import { RunOptions } from './RunOptions';

/** Choix « shell par défaut » des scripts : aucun profil ne porte cet identifiant. */
const DEFAULT_SHELL = '@default';

/**
 * Paramètres du dépôt › Commandes : où chercher les scripts (sous-dossiers, fichiers de
 * script), le terminal où ils s'exécutent, les scripts trouvés (chacun masquable du menu
 * Commandes, ou exécuté en administrateur), puis les commandes personnalisées propres au
 * dépôt.
 */
export function RepoCommandsSection({ path }: { path: string }) {
  const t = useT();
  const scripts = useRun((s) => s.scripts[path]);
  const profiles = useRun((s) => s.profiles);
  const commands = useRun((s) => s.commands);
  const scriptProfile = useSettings((s) => s.scriptProfiles[path] ?? '');
  // Profil des scripts du dépôt une fois résolu (choix du dépôt, sinon le terminal) : base
  // du choix automatique de chaque script. Relu quand l'un des deux réglages change.
  const terminalProfile = useSettings((s) => s.terminalProfile);
  const base = useMemo(
    () => (profiles ? scriptProfileFor(path, profiles) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [path, profiles, scriptProfile, terminalProfile],
  );
  const scan = useSettings((s) => s.scriptScans[path] ?? DEFAULT_SCRIPT_SCAN);
  const shared = commandsFor(commands, path).filter((c) => !c.repo).length;

  // Astuce React : dépendre des deux booléens (et non de l'objet `scan`, recréé quand il
  // vaut la valeur par défaut) évite de relire le dépôt à chaque rendu.
  useEffect(() => {
    void useRun.getState().loadScripts(path);
  }, [path, scan.subfolders, scan.files]);

  useEffect(() => {
    void useRun
      .getState()
      .loadProfiles()
      .catch(() => undefined);
  }, []);

  const setScan = (patch: Partial<ScriptScan>) => {
    const scriptScans = { ...useSettings.getState().scriptScans };
    const next = { ...scan, ...patch };
    // Le choix par défaut n'est pas enregistré (réglages exportés plus courts).
    if (
      next.subfolders === DEFAULT_SCRIPT_SCAN.subfolders &&
      next.files === DEFAULT_SCRIPT_SCAN.files
    )
      delete scriptScans[path];
    else scriptScans[path] = next;
    useSettings.getState().set({ scriptScans });
  };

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

  const empty = scripts && scripts.packages.length === 0 && scripts.files.length === 0;

  return (
    <div className="settings-section">
      <h3>{t('run.repo.scriptsTitle')}</h3>
      <p className="section-desc">{t('run.repo.scriptsDesc')}</p>
      <Setting title={t('run.repo.subfolders')} desc={t('run.repo.subfoldersDesc')}>
        <Switch
          on={scan.subfolders}
          onChange={(subfolders) => setScan({ subfolders })}
          label={t('run.repo.subfolders')}
        />
      </Setting>
      <Setting title={t('run.repo.files')} desc={t('run.repo.filesDesc')}>
        <Switch
          on={scan.files}
          onChange={(files) => setScan({ files })}
          label={t('run.repo.files')}
        />
      </Setting>
      <Setting title={t('run.repo.scriptProfile')} desc={t('run.repo.scriptProfileDesc')}>
        <Select
          value={scriptProfile}
          options={options}
          onChange={setScriptProfile}
          aria-label={t('run.repo.scriptProfile')}
        />
      </Setting>
      {!scripts ? (
        <Spinner />
      ) : empty ? (
        <p className="section-desc">
          {t(scan.subfolders ? 'run.repo.noScriptsDeep' : 'run.repo.noScripts')}
        </p>
      ) : (
        <>
          <p className="desc">{t('run.repo.optionsHint')}</p>
          {scripts.packages.length > 0 && (
            <div className="package-scripts">
              {scripts.packages.map((p) => (
                <PackageGroup
                  key={p.dir}
                  path={path}
                  package_={p}
                  base={base}
                  profiles={profiles}
                />
              ))}
            </div>
          )}
          {scripts.files.length > 0 && (
            <div className="package-scripts">
              <div className="package-scripts-head">
                <FileTerminal size={13} />
                <span>{t('run.scriptFiles')}</span>
              </div>
              {scripts.files.map((f) => (
                <ScriptRow
                  key={f.path}
                  path={path}
                  optionKey={scriptFileKey(f.path)}
                  name={
                    <>
                      {scriptFileIcon(f.kind, 13)} {f.path}
                    </>
                  }
                  detail={SCRIPT_RUNNERS[f.kind]}
                  kind={f.kind}
                  base={base}
                  profiles={profiles}
                  onRun={() => void runScriptFile(path, f.path, f.kind)}
                />
              ))}
            </div>
          )}
          {scripts.truncated && <p className="desc">{t('run.truncated')}</p>}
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

/** Scripts d'un package.json : son dossier et son gestionnaire, puis une ligne par script. */
function PackageGroup({
  path,
  package_,
  base,
  profiles,
}: {
  path: string;
  package_: PackageScripts;
  base: string | null;
  profiles: TerminalProfile[] | null;
}) {
  return (
    <>
      <div className="package-scripts-head">
        <Package size={13} />
        <span className="mono">{folderLabel(package_.dir)}</span>
        <span>· {package_.manager}</span>
      </div>
      {package_.scripts.map((s) => (
        <ScriptRow
          key={s.name}
          path={path}
          optionKey={packageScriptKey(package_.dir, s.name)}
          name={s.name}
          detail={s.command}
          kind={null}
          base={base}
          profiles={profiles}
          onRun={() => void runPackageScript(path, package_.dir, s.name)}
        />
      ))}
    </>
  );
}

/**
 * Ligne d'un script trouvé : exécuter, nom, commande (ou interpréteur), où l'exécuter
 * (automatique d'après son type, ou un profil choisi : PowerShell de Visual Studio…), puis
 * ses options (masqué, administrateur), gardées dans les réglages du dépôt. Astuce React :
 * le sélecteur ne lit que les options de ce script, la ligne ne se redessine pas quand une
 * autre change.
 */
function ScriptRow({
  path,
  optionKey,
  name,
  detail,
  kind,
  base,
  profiles,
  onRun,
}: {
  path: string;
  optionKey: string;
  name: ReactNode;
  detail: string;
  /** Type du fichier de script (`null` : script de package.json). */
  kind: ScriptKind | null;
  base: string | null;
  profiles: TerminalProfile[] | null;
  onRun: () => void;
}) {
  const t = useT();
  const options = useSettings((s) => s.scriptOptions[path]?.[optionKey]);
  const usable = (profiles ?? []).filter(runsScripts);
  const auto = autoRunnerFor(kind, base, profiles ?? []);
  const autoName = profileName(auto, profiles, t) ?? t('run.defaultShell');
  const chosen = usable.some((p) => p.id === options?.profile) ? options!.profile! : '';
  const runners: SelectItem<string>[] = [
    { value: '', label: t('run.runner.auto', { name: autoName }) },
    ...(usable.length ? ['-' as const] : []),
    ...usable.map((p) => ({
      value: p.id,
      label: profileName(p.id, profiles, t)!,
      icon: profileIcon(p, 14),
    })),
  ];
  return (
    <div className={`package-script${options?.hidden ? ' is-hidden' : ''}`}>
      <button type="button" className="icon-btn small" title={t('run.editor.run')} onClick={onRun}>
        <Play size={14} />
      </button>
      <span className="package-script-name mono">{name}</span>
      <span className="package-script-command mono" title={detail}>
        {detail}
      </span>
      {usable.length > 0 && (
        <Select
          className="package-script-runner"
          value={chosen}
          options={runners}
          aria-label={t('run.runner.label')}
          title={t('run.runner.title')}
          onChange={(profile) =>
            setScriptOptions(path, optionKey, { profile: profile || undefined })
          }
        />
      )}
      <RunOptions
        hidden={options?.hidden}
        admin={options?.admin}
        onChange={(patch) => setScriptOptions(path, optionKey, patch)}
      />
    </div>
  );
}
