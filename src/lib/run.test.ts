import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SCRIPT_SCAN, scriptScanFor, useSettings } from '../store/settings';
import { commandsFor, visibleCommandsFor } from '../store/run';
import {
  fileDir,
  fileName,
  packageScriptKey,
  profileName,
  scriptFileKey,
  scriptOptionsFor,
  scriptProfileFor,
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
