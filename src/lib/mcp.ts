/**
 * Serveur MCP de Gitsune (`gitsune --mcp`, moteur `mcp.rs`) : configuration à donner à
 * chaque assistant de code pour qu'il le lance.
 */
import type { McpInfo } from './types';

/** Assistants dont on donne la configuration. */
export const MCP_TARGETS = ['claude', 'copilot', 'vscode', 'other'] as const;
export type McpTarget = (typeof MCP_TARGETS)[number];

/** Argument entre guillemets pour un terminal (chemins avec espaces : Program Files…). */
const quote = (value: string) => (/[\s"'$`\\]/.test(value) ? JSON.stringify(value) : value);

/** Commande ou fichier de configuration qui ajoute le serveur à l'assistant `target`. */
export function mcpSnippet(target: McpTarget, info: Pick<McpInfo, 'command' | 'args'>): string {
  const { command, args } = info;
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  switch (target) {
    case 'claude':
      return `claude mcp add --scope user gitsune -- ${[command, ...args].map(quote).join(' ')}`;
    case 'copilot':
      // ~/.copilot/mcp-config.json (GitHub Copilot CLI).
      return json({ mcpServers: { gitsune: { type: 'local', command, args, tools: ['*'] } } });
    case 'vscode':
      // mcp.json de VS Code (utilisateur ou .vscode/) : GitHub Copilot en mode agent.
      return json({ servers: { gitsune: { type: 'stdio', command, args } } });
    case 'other':
      // Claude Desktop, Cursor, Windsurf… : format `mcpServers` courant.
      return json({ mcpServers: { gitsune: { command, args } } });
  }
}
