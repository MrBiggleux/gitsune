import { describe, expect, it } from 'vitest';
import { commandOf, placeholdersIn, profilesFor, shellOf } from './readmeCommands';
import type { TerminalProfile } from './types';

describe('commandes d’un README', () => {
  it('shell d’après le langage du bloc', () => {
    expect(shellOf('bash')).toBe('posix');
    expect(shellOf('PowerShell')).toBe('powershell');
    expect(shellOf('bat')).toBe('cmd');
    expect(shellOf('json')).toBeNull();
    expect(commandOf('js', 'npm ci')).toBeNull();
  });

  it('invites retirées ; session de console : seulement les commandes', () => {
    expect(commandOf('bash', '$ npm ci\n$ npm run dev')?.text).toBe('npm ci\nnpm run dev');
    expect(commandOf('powershell', 'PS C:\\src> dotnet build')?.text).toBe('dotnet build');
    const session = commandOf(
      'console',
      '$ npm run lint\n> gitsune@0.5.0 lint\n> eslint .\n\n$ npm run typecheck',
    );
    expect(session).toEqual({
      shell: 'posix',
      text: 'npm run lint\nnpm run typecheck',
      placeholders: [],
    });
    expect(commandOf('sh', '   \n')).toBeNull();
  });

  it('valeurs à compléter repérées, pas les redirections ni les heredocs', () => {
    expect(placeholdersIn('export GITHUB_TOKEN=<votre-jeton>')).toEqual(['<votre-jeton>']);
    expect(placeholdersIn('curl -H "Authorization: YOUR_API_KEY" {{url}}')).toEqual([
      'YOUR_API_KEY',
      '{{url}}',
    ]);
    expect(placeholdersIn('cat <<EOF > out.txt\nwc -l < input.txt')).toEqual([]);
  });

  it('terminaux du bon shell d’abord, ceux sans script écartés', () => {
    const profile = (id: string, shell: TerminalProfile['shell']) =>
      ({ id, tool: 'pwsh', detail: null, shell }) as TerminalProfile;
    const list = [
      profile('pwsh', 'powershell'),
      profile('git-bash', 'none'),
      profile('cmd', 'cmd'),
      profile('wsl', 'posix'),
    ];
    expect(profilesFor(list, 'posix').map((p) => p.id)).toEqual(['wsl', 'pwsh', 'cmd']);
  });
});
