import { beforeEach, describe, expect, it } from 'vitest';
import { useSettings } from '../store/settings';
import { commandsFor } from '../store/run';
import { profileName, scriptProfileFor, shortCommand } from './run';
import type { CustomCommand, TerminalProfile } from './types';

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
});
