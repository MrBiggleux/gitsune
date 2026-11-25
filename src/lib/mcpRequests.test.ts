import { describe, expect, it } from 'vitest';
import { translate, type MessageKey } from '../i18n';
import { useRepos } from '../store/repos';
import { describeMcpRequest, needsConfirmation, replyText, runMcpRequest } from './mcpRequests';
import type { McpRequest } from './types';

const REPO = '/home/demo/projets/gitsune';
const t = (key: MessageKey, params?: Record<string, string | number>) =>
  translate('fr', key, params);
const request = (tool: McpRequest['tool'], args: McpRequest['arguments'] = {}): McpRequest => ({
  id: `r-${tool}`,
  tool,
  repository: REPO,
  arguments: args,
  client: 'Claude Code',
});

describe('outils MCP d’écriture', () => {
  it('décrit la demande à confirmer', () => {
    expect(
      describeMcpRequest(request('create_branch', { name: 'feature/x', from: 'develop' }), t),
    ).toBe('Créer la branche feature/x depuis develop et l’extraire');
    expect(describeMcpRequest(request('create_branch', { name: 'x', checkout: false }), t)).toBe(
      'Créer la branche x depuis la position actuelle',
    );
    expect(describeMcpRequest(request('commit', { message: 'm', stageAll: true }), t)).toBe(
      'Indexer toutes les modifications, puis les committer',
    );
    expect(describeMcpRequest(request('push'), t)).toBe('Pousser la branche courante');
    expect(needsConfirmation(request('open_repository'))).toBe(false);
    expect(needsConfirmation(request('fetch'))).toBe(true);
  });

  it('rend compte de ce que l’utilisateur a vu', () => {
    expect(replyText([], true)).toBe('Done.');
    expect(replyText([], false)).toBe('Not done.');
    expect(replyText([{ title: 'Échec', detail: 'réseau' }, { title: 'Fin' }], false)).toBe(
      'Échec: réseau\nFin',
    );
  });

  it('exécute la demande par les actions de Gitsune (moteur de démo)', async () => {
    const created = await runMcpRequest(request('create_branch', { name: 'mcp/essai' }));
    expect(created.ok).toBe(true);
    const repo = Object.values(useRepos.getState().repos).find((r) => r.info?.name === 'gitsune');
    expect(repo?.refs.some((r) => r.kind === 'local' && r.shorthand === 'mcp/essai')).toBe(true);
    expect(repo?.info?.head.branch).toBe('mcp/essai');

    // Déjà là : échec, avec le message notifié à l'utilisateur.
    const again = await runMcpRequest(request('create_branch', { name: 'mcp/essai' }));
    expect(again.ok).toBe(false);
    expect(again.message).not.toBe('Not done.');

    const unknown = await runMcpRequest(request('checkout', { branch: 'nulle-part' }));
    expect(unknown.ok).toBe(false);
  });
});
