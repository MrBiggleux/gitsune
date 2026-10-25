import { describe, expect, it } from 'vitest';
import { mcpSnippet } from './mcp';

describe('configuration du serveur MCP', () => {
  const info = { command: 'C:\\Program Files\\Gitsune\\gitsune.exe', args: ['--mcp'] };

  it('Claude Code : commande, chemin entre guillemets', () => {
    expect(mcpSnippet('claude', info)).toBe(
      'claude mcp add --scope user gitsune -- "C:\\\\Program Files\\\\Gitsune\\\\gitsune.exe" --mcp',
    );
    expect(mcpSnippet('claude', { command: '/opt/gitsune', args: ['--mcp'] })).toBe(
      'claude mcp add --scope user gitsune -- /opt/gitsune --mcp',
    );
  });

  it('fichiers JSON de Copilot CLI, VS Code et des autres clients', () => {
    expect(JSON.parse(mcpSnippet('copilot', info)).mcpServers.gitsune).toEqual({
      type: 'local',
      command: info.command,
      args: ['--mcp'],
      tools: ['*'],
    });
    expect(JSON.parse(mcpSnippet('vscode', info)).servers.gitsune.type).toBe('stdio');
    expect(JSON.parse(mcpSnippet('other', info)).mcpServers.gitsune.command).toBe(info.command);
  });
});
