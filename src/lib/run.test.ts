import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SCRIPT_SCAN, scriptScanFor, useSettings } from '../store/settings';
import { commandsFor, visibleCommandsFor } from '../store/run';
import {
  autoRunnerFor,
  fileDir,
  fileName,
  packageScriptKey,
  profileName,
  scriptFileKey,
  scriptOptionsFor,
  scriptProfileFor,
  scriptRunnerFor,
  setScriptOptions,
  shortCommand,
  visibleScripts,
} from './run';
import type { CustomCommand, RepoScripts, TerminalProfile } from './types';

const PROFILES: TerminalProfile[] = [
  { id: 'wt', tool: 'windows-terminal', detail: null, shell: 'none' },
  { id: 'pwsh', tool: 'pwsh', detail: null, shell: 'powershell' },
  {
    id: 'vs-powershell:1',
    tool: 'vs-powershell',
    detail: 'Visual Studio Community 2026',
    shell: 'powershell',
  },
];

const WINDOWS: TerminalProfile[] = [
  ...PROFILES,
  { id: 'powershell', tool: 'windows-powershell', detail: null, shell: 'powershell' },
  { id: 'cmd', tool: 'cmd', detail: null, shell: 'cmd' },
  { id: 'vs-cmd:1', tool: 'vs-cmd', detail: 'Visual Studio Community 2026', shell: 'cmd' },
];

describe('interpréteur des scripts', () => {
  beforeEach(() =>
    useSettings.setState({ terminalProfile: '', scriptProfiles: {}, scriptOptions: {} }),
  );

  it('choisit le shell qui convient au type de fichier', () => {
    // Profil du dépôt qui convient : gardé.
    expect(autoRunnerFor('powershell', 'vs-powershell:1', WINDOWS)).toBe('vs-powershell:1');
    expect(autoRunnerFor('batch', 'cmd', WINDOWS)).toBe('cmd');
    // .cmd depuis PowerShell : cmd ; .ps1 depuis cmd : PowerShell 7 d'abord.
    expect(autoRunnerFor('batch', 'pwsh', WINDOWS)).toBe('cmd');
    expect(autoRunnerFor('powershell', 'cmd', WINDOWS)).toBe('pwsh');
    expect(
      autoRunnerFor(
        'powershell',
        'cmd',
        WINDOWS.filter((p) => p.id !== 'pwsh'),
      ),
    ).toBe('powershell');
    // Visual Studio : le jumeau de la même installation garde l'environnement.
    expect(autoRunnerFor('batch', 'vs-powershell:1', WINDOWS)).toBe('vs-cmd:1');
    expect(autoRunnerFor('powershell', 'vs-cmd:1', WINDOWS)).toBe('vs-powershell:1');
    // Python, node, package.json : le profil du dépôt tel quel.
    expect(autoRunnerFor('python', 'cmd', WINDOWS)).toBe('cmd');
    expect(autoRunnerFor(null, null, WINDOWS)).toBeNull();
  });

  it('le profil choisi pour un script passe avant le choix automatique', () => {
    const key = 'file:build.ps1';
    expect(scriptRunnerFor('/r', key, 'powershell', WINDOWS)).toBe('pwsh');
    setScriptOptions('/r', key, { profile: 'vs-powershell:1' });
    expect(scriptRunnerFor('/r', key, 'powershell', WINDOWS)).toBe('vs-powershell:1');
    // Profil désinstallé : retour au choix automatique.
    expect(scriptRunnerFor('/r', key, 'powershell', PROFILES.slice(0, 2))).toBe('pwsh');
    // « Automatique » : l'option disparaît des réglages.
    setScriptOptions('/r', key, { profile: undefined });
    expect(useSettings.getState().scriptOptions).toEqual({});
  });
});

describe('terminaux et commandes', () => {
  beforeEach(() => useSettings.setState({ terminalProfile: '', scriptProfiles: {} }));

  it('profil des scripts : celui du dépôt, sinon le terminal choisi s’il exécute des scripts', () => {
    expect(scriptProfileFor('/r', PROFILES)).toBeNull();
    useSettings.setState({ terminalProfile: 'pwsh' });
    expect(scriptProfileFor('/r', PROFILES)).toBe('pwsh');
    // Windows Terminal n'exécute pas de script : shell par défaut.
    useSettings.setState({ terminalProfile: 'wt' });
    expect(scriptProfileFor('/r', PROFILES)).toBeNull();
    useSettings.setState({ scriptProfiles: { '/r': 'vs-powershell:1' } });
    expect(scriptProfileFor('/r', PROFILES)).toBe('vs-powershell:1');
    // Choix « shell par défaut », ou profil désinstallé.
    useSettings.setState({ terminalProfile: 'pwsh', scriptProfiles: { '/r': '@default' } });
    expect(scriptProfileFor('/r', PROFILES)).toBeNull();
    expect(scriptProfileFor('/autre', PROFILES)).toBe('pwsh');
  });

  it('libellés et commandes proposées', () => {
    useSettings.setState({ language: 'fr' });
    expect(profileName('vs-powershell:1', PROFILES)).toBe(
      'Developer PowerShell · VS Community 2026',
    );
    expect(profileName('absent', PROFILES)).toBeNull();
    expect(shortCommand('tsc -b   &&\n vite build', 12)).toBe('tsc -b && v…');
    const command = (id: string, repo: string | null): CustomCommand => ({
      id,
      name: id,
      script: 'x',
      profile: null,
      repo,
    });
    const all = [command('a', null), command('b', '/r'), command('c', '/autre')];
    expect(commandsFor(all, '/r').map((c) => c.id)).toEqual(['a', 'b']);
    expect(commandsFor(null, '/r')).toEqual([]);
  });

  it('où chercher les scripts : réglage du dépôt, sinon la racine avec les fichiers', () => {
    useSettings.setState({ scriptScans: {} });
    expect(scriptScanFor('/r')).toEqual(DEFAULT_SCRIPT_SCAN);
    expect(DEFAULT_SCRIPT_SCAN).toEqual({ subfolders: false, files: true });
    useSettings.setState({ scriptScans: { '/r': { subfolders: true, files: false } } });
    expect(scriptScanFor('/r')).toEqual({ subfolders: true, files: false });
    expect(scriptScanFor('/autre')).toEqual(DEFAULT_SCRIPT_SCAN);
  });

  it('options des scripts : masqués hors du menu, réglages sans option vide', () => {
    useSettings.setState({ scriptOptions: {} });
    const scripts: RepoScripts = {
      packages: [
        {
          dir: '',
          manager: 'npm',
          scripts: [
            { name: 'build', command: 'vite build' },
            { name: 'dev', command: 'vite' },
          ],
        },
        { dir: 'site', manager: 'pnpm', scripts: [{ name: 'build', command: 'astro build' }] },
      ],
      files: [
        { path: 'scripts/a.sh', kind: 'shell' },
        { path: 'b.ps1', kind: 'powershell' },
      ],
      truncated: false,
    };
    const options = (path: string) => useSettings.getState().scriptOptions[path];
    // Sans option : la liste telle quelle.
    expect(visibleScripts(scripts, options('/r'))).toBe(scripts);
    setScriptOptions('/r', packageScriptKey('', 'dev'), { hidden: true });
    setScriptOptions('/r', packageScriptKey('site', 'build'), { hidden: true, admin: true });
    setScriptOptions('/r', scriptFileKey('b.ps1'), { hidden: true });
    setScriptOptions('/r', scriptFileKey('scripts/a.sh'), { admin: true });
    const shown = visibleScripts(scripts, options('/r'));
    expect(shown.packages.map((p) => [p.dir, p.scripts.map((s) => s.name)])).toEqual([
      ['', ['build']],
    ]);
    expect(shown.files.map((f) => f.path)).toEqual(['scripts/a.sh']);
    // Autre dépôt : rien de masqué.
    expect(visibleScripts(scripts, options('/autre'))).toBe(scripts);
    expect(scriptOptionsFor('/r', scriptFileKey('scripts/a.sh'))).toEqual({ admin: true });
    // Options retirées une à une : plus rien d'enregistré pour le dépôt.
    setScriptOptions('/r', packageScriptKey('', 'dev'), { hidden: false });
    setScriptOptions('/r', packageScriptKey('site', 'build'), { hidden: false });
    expect(scriptOptionsFor('/r', packageScriptKey('site', 'build'))).toEqual({ admin: true });
    setScriptOptions('/r', packageScriptKey('site', 'build'), { admin: false });
    setScriptOptions('/r', scriptFileKey('b.ps1'), { hidden: false });
    setScriptOptions('/r', scriptFileKey('scripts/a.sh'), { admin: false });
    expect(useSettings.getState().scriptOptions).toEqual({});
  });

  it('commandes masquées hors du menu', () => {
    const command = (id: string, hidden?: boolean): CustomCommand => ({
      id,
      name: id,
      script: 'x',
      profile: null,
      repo: null,
      hidden,
    });
    const all = [command('a'), command('b', true), command('c', false)];
    expect(visibleCommandsFor(all, '/r').map((c) => c.id)).toEqual(['a', 'c']);
  });

  it('nom et dossier d’un fichier de script', () => {
    expect(fileName('scripts/ci/build.ps1')).toBe('build.ps1');
    expect(fileDir('scripts/ci/build.ps1')).toBe('scripts/ci');
    expect(fileName('build.ps1')).toBe('build.ps1');
    expect(fileDir('build.ps1')).toBe('');
  });
});
