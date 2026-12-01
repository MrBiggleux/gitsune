import {
  FileCode,
  FileTerminal,
  Folder,
  Hammer,
  Package,
  Play,
  Settings2,
  ShieldAlert,
  SquareTerminal,
  Zap,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { t, type Translate } from '../../i18n';
import { openTerminal } from '../../lib/open';
import { isWindows } from '../../lib/platform';
import {
  fileDir,
  fileName,
  packageScriptKey,
  profileLabel,
  profileName,
  runCustomCommand,
  runPackageScript,
  runScriptFile,
  runsScripts,
  SCRIPT_RUNNERS,
  scriptFileKey,
  scriptOptionsFor,
  shortCommand,
  visibleScripts,
} from '../../lib/run';
import { formatShortcut } from '../../lib/shortcuts';
import type { PackageScripts, ScriptFile, ScriptKind, TerminalProfile } from '../../lib/types';
import { useRun, visibleCommandsFor } from '../../store/run';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import type { MenuEntry, MenuItem } from '../Menu';
import type { SelectItem } from '../Select';

/** Au-delà, les scripts d'un package.json (ou les fichiers de script) passent en sous-menus. */
const MAX_SCRIPTS_INLINE = 12;

/** Icône d'un fichier de script : terminal pour les shells, code pour Node et Python. */
export const scriptFileIcon = (kind: ScriptKind, size = 15) =>
  kind === 'node' || kind === 'python' ? <FileCode size={size} /> : <FileTerminal size={size} />;

/** Icône d'un script exécuté en administrateur (bouclier), sinon `icon`. */
const adminIcon = (admin: boolean | undefined, icon: ReactNode) =>
  admin ? <ShieldAlert size={15} /> : icon;

/** Libellé du dossier d'un package.json ou d'un fichier (vide : la racine du dépôt). */
export const folderLabel = (dir: string) => dir || t('run.repoRoot');

/** Entrées des scripts d'un package.json. */
const packageEntries = (path: string, package_: PackageScripts): MenuEntry[] =>
  package_.scripts.map((s) => ({
    label: s.name,
    icon: adminIcon(
      scriptOptionsFor(path, packageScriptKey(package_.dir, s.name)).admin,
      <Play size={15} />,
    ),
    shortcut: shortCommand(s.command),
    onClick: () => void runPackageScript(path, package_.dir, s.name),
  }));

/** Section des package.json : un seul, ses scripts ; plusieurs, un sous-menu par dossier. */
function packageItems(path: string, packages: PackageScripts[]): MenuItem[] {
  if (packages.length === 0) return [];
  if (packages.length === 1) {
    const [only] = packages;
    const scripts = packageEntries(path, only);
    const title = only.dir
      ? t('run.packageScriptsIn', { manager: only.manager, dir: only.dir })
      : t('run.packageScripts', { manager: only.manager });
    return [
      `#${title}`,
      ...(scripts.length > MAX_SCRIPTS_INLINE
        ? [
            {
              label: t('run.allScripts', { count: scripts.length }),
              icon: <Play size={15} />,
              children: scripts,
            },
          ]
        : scripts),
    ];
  }
  return [
    `#${t('run.packagesTitle')}`,
    ...packages.map((p): MenuEntry => ({
      label: folderLabel(p.dir),
      icon: <Package size={15} />,
      shortcut: `${p.manager} · ${p.scripts.length}`,
      children: packageEntries(path, p),
    })),
  ];
}

/** Section des fichiers de script : en liste, ou un sous-menu par dossier s'ils sont nombreux. */
function fileItems(path: string, files: ScriptFile[]): MenuItem[] {
  if (files.length === 0) return [];
  const entry = (f: ScriptFile, label: string): MenuEntry => ({
    label,
    icon: adminIcon(scriptOptionsFor(path, scriptFileKey(f.path)).admin, scriptFileIcon(f.kind)),
    // Interpréteur choisi pour ce script (Developer PowerShell…), sinon celui de son type.
    shortcut:
      profileName(
        scriptOptionsFor(path, scriptFileKey(f.path)).profile ?? null,
        useRun.getState().profiles,
      ) ?? SCRIPT_RUNNERS[f.kind],
    onClick: () => void runScriptFile(path, f.path, f.kind),
  });
  if (files.length <= MAX_SCRIPTS_INLINE)
    return [`#${t('run.scriptFiles')}`, ...files.map((f) => entry(f, f.path))];
  const folders = new Map<string, ScriptFile[]>();
  for (const f of files) folders.set(fileDir(f.path), [...(folders.get(fileDir(f.path)) ?? []), f]);
  return [
    `#${t('run.scriptFiles')}`,
    ...[...folders].map(([dir, inside]): MenuEntry => ({
      label: folderLabel(dir),
      icon: <Folder size={15} />,
      shortcut: String(inside.length),
      children: inside.map((f) => entry(f, fileName(f.path))),
    })),
  ];
}

/** Icône d'un profil : marteau pour les environnements de développement de Visual Studio. */
export const profileIcon = (profile: TerminalProfile | null, size = 15) =>
  profile?.tool === 'vs-powershell' || profile?.tool === 'vs-cmd' ? (
    <Hammer size={size} />
  ) : (
    <SquareTerminal size={size} />
  );

/** Profils proposés pour exécuter un script : le shell par défaut, puis ceux qui en exécutent. */
export function scriptProfileOptions(
  profiles: TerminalProfile[] | null,
  tr: Translate,
  defaultLabel: string,
): SelectItem<string>[] {
  const usable = (profiles ?? []).filter(runsScripts);
  return [
    { value: '', label: defaultLabel },
    ...(usable.length ? ['-' as const] : []),
    ...usable.map((p) => ({ value: p.id, label: profileLabel(p, tr), icon: profileIcon(p, 14) })),
  ];
}

/**
 * Menu du bouton Terminal : terminal par défaut, terminaux installés (PowerShell, Visual
 * Studio, Git Bash…), en administrateur (Windows), réglages. Le raccourci s'affiche en face
 * du terminal qu'il ouvre.
 */
export async function terminalMenu(path: string): Promise<MenuItem[]> {
  const profiles = await useRun
    .getState()
    .loadProfiles()
    .catch(() => [] as TerminalProfile[]);
  const chosen = useSettings.getState().terminalProfile;
  const current = profiles.some((p) => p.id === chosen) ? chosen : '';
  const shortcut = formatShortcut({ mod: true, shift: true, key: 'T' }, t);
  const entry = (id: string, label: string, profile: TerminalProfile | null): MenuEntry => ({
    label,
    icon: profileIcon(profile),
    shortcut: id === current ? shortcut : undefined,
    onClick: () => void openTerminal(path, false, id),
  });
  return [
    entry('', t('run.defaultTerminal'), null),
    profiles.length > 0 && `#${t('run.installed')}`,
    ...profiles.map((p) => entry(p.id, profileLabel(p), p)),
    isWindows && '-',
    isWindows && {
      label: t('repo.toolbar.terminalAdmin'),
      icon: <ShieldAlert size={15} />,
      onClick: () => void openTerminal(path, true),
    },
    '-',
    {
      label: t('run.terminalSettings'),
      icon: <Settings2 size={15} />,
      onClick: () => useUi.getState().open({ kind: 'settings', section: 'terminal' }),
    },
  ];
}

/**
 * Menu du bouton Commandes : scripts des package.json et fichiers de script (relus à chaque
 * ouverture, là où les paramètres du dépôt disent de chercher), commandes personnalisées du
 * dépôt, puis leur gestion. Les scripts et commandes masqués n'y sont pas ; ceux exécutés en
 * administrateur portent un bouclier.
 */
export async function commandsMenu(path: string): Promise<MenuItem[]> {
  const run = useRun.getState();
  const [scripts, commands, profiles] = await Promise.all([
    run.loadScripts(path),
    run.loadCommands().catch(() => []),
    run.loadProfiles().catch(() => [] as TerminalProfile[]),
  ]);
  const mine = visibleCommandsFor(commands, path).map((c): MenuEntry => ({
    label: c.name,
    icon: adminIcon(c.admin, <Zap size={15} />),
    // Terminal de la commande, abrégé : le nom doit rester lisible.
    shortcut: shortCommand(profileName(c.profile, profiles) ?? '', 24) || undefined,
    onClick: () => void runCustomCommand(path, c),
  }));
  const manage: MenuEntry = {
    label: t('run.manage'),
    icon: <Settings2 size={15} />,
    onClick: () => useUi.getState().open({ kind: 'repo-settings', path, section: 'commands' }),
  };
  const shown = visibleScripts(scripts, useSettings.getState().scriptOptions[path]);
  const found = [...packageItems(path, shown.packages), ...fileItems(path, shown.files)];
  return [
    ...found,
    scripts.truncated && { label: t('run.truncated'), disabled: true },
    mine.length > 0 && `#${t('run.customCommands')}`,
    ...mine,
    found.length === 0 && mine.length === 0 && { label: t('run.empty'), disabled: true },
    '-',
    manage,
  ];
}
