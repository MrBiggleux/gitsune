import { Hammer, Play, Settings2, ShieldAlert, SquareTerminal, Zap } from 'lucide-react';
import { t, type Translate } from '../../i18n';
import { openTerminal } from '../../lib/open';
import { isWindows } from '../../lib/platform';
import {
  profileLabel,
  profileName,
  runCustomCommand,
  runPackageScript,
  runsScripts,
  shortCommand,
} from '../../lib/run';
import { formatShortcut } from '../../lib/shortcuts';
import type { TerminalProfile } from '../../lib/types';
import { commandsFor, useRun } from '../../store/run';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import type { MenuEntry, MenuItem } from '../Menu';
import type { SelectItem } from '../Select';

/** Au-delà, les scripts de package.json passent dans un sous-menu. */
const MAX_SCRIPTS_INLINE = 12;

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
 * Menu du bouton Commandes : scripts du package.json (relu à chaque ouverture) et commandes
 * personnalisées du dépôt, puis leur gestion.
 */
export async function commandsMenu(path: string): Promise<MenuItem[]> {
  const run = useRun.getState();
  const [package_, commands, profiles] = await Promise.all([
    run.loadPackage(path),
    run.loadCommands().catch(() => []),
    run.loadProfiles().catch(() => [] as TerminalProfile[]),
  ]);
  const scripts: MenuEntry[] = (package_?.scripts ?? []).map((s) => ({
    label: s.name,
    icon: <Play size={15} />,
    shortcut: shortCommand(s.command),
    onClick: () => void runPackageScript(path, s.name),
  }));
  const mine = commandsFor(commands, path).map((c): MenuEntry => ({
    label: c.name,
    icon: <Zap size={15} />,
    // Terminal de la commande, abrégé : le nom doit rester lisible.
    shortcut: shortCommand(profileName(c.profile, profiles) ?? '', 24) || undefined,
    onClick: () => void runCustomCommand(path, c),
  }));
  const manage: MenuEntry = {
    label: t('run.manage'),
    icon: <Settings2 size={15} />,
    onClick: () => useUi.getState().open({ kind: 'repo-settings', path, section: 'commands' }),
  };
  return [
    scripts.length > 0 && `#${t('run.packageScripts', { manager: package_!.manager })}`,
    ...(scripts.length > MAX_SCRIPTS_INLINE
      ? [
          {
            label: t('run.allScripts', { count: scripts.length }),
            icon: <Play size={15} />,
            children: scripts,
          },
        ]
      : scripts),
    mine.length > 0 && `#${t('run.customCommands')}`,
    ...mine,
    scripts.length === 0 && mine.length === 0 && { label: t('run.empty'), disabled: true },
    '-',
    manage,
  ];
}
