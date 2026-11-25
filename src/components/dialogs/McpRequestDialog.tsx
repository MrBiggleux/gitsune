import {
  Archive,
  ArrowDownToLine,
  ArrowUpFromLine,
  Bot,
  FolderGit2,
  FolderOpen,
  GitBranch,
  GitBranchPlus,
  GitCommitVertical,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { describeMcpRequest } from '../../lib/mcpRequests';
import type { McpRequest, McpWriteTool } from '../../lib/types';
import { answerMcpRequest, useMcpRequests } from '../../store/mcpRequests';
import { repoName } from '../../store/recent';
import { Modal } from '../ui';

const ICONS: Record<McpWriteTool, LucideIcon> = {
  create_branch: GitBranchPlus,
  checkout: GitBranch,
  commit: GitCommitVertical,
  stash: Archive,
  fetch: RefreshCw,
  pull: ArrowDownToLine,
  push: ArrowUpFromLine,
  open_repository: FolderOpen,
};

/**
 * Confirmation d'une demande d'un outil MCP d'écriture (lot 3 de l'assistant) : assistant,
 * dépôt, opération et message éventuel. Échap ou la croix refusent ; rien n'est fait sans
 * « Autoriser ». Les demandes suivantes attendent leur tour.
 */
export function McpRequestDialog() {
  const t = useT();
  const request = useMcpRequests((s) => s.queue[0]);
  const waiting = useMcpRequests((s) => s.queue.length);
  // Astuce React : la dernière demande reste affichée le temps de l'animation de sortie
  // (état mis à jour pendant le rendu, sans effet).
  const [last, setLast] = useState<McpRequest | undefined>(request);
  if (request && request !== last) setLast(request);
  const shown = request ?? last;
  if (!shown) return null;
  const answer = (allow: boolean) => request && answerMcpRequest(request, allow);
  const Icon = ICONS[shown.tool] ?? GitBranch;
  const message = shown.tool === 'commit' || shown.tool === 'stash' ? shown.arguments.message : '';

  return (
    <Modal
      open={!!request}
      onClose={() => answer(false)}
      title={t('assist.mcp.request.title', {
        client: shown.client ?? t('assist.mcp.request.someone'),
      })}
      icon={<Bot size={18} className="accent-icon" />}
      width={480}
      footer={
        <>
          {waiting > 1 && (
            <span className="faint mcp-request-more">
              {t('assist.mcp.request.more', { count: waiting - 1 })}
            </span>
          )}
          <button type="button" className="btn ghost" onClick={() => answer(false)}>
            {t('assist.mcp.request.refuse')}
          </button>
          <button type="button" className="btn primary" onClick={() => answer(true)}>
            {t('assist.mcp.request.allow')}
          </button>
        </>
      }
    >
      <div className="mcp-request">
        <p className="faint">{t('assist.mcp.request.intro')}</p>
        <div className="mcp-request-repo">
          <FolderGit2 size={15} />
          <strong>{repoName(shown.repository)}</strong>
          <span className="mono faint">{shown.repository}</span>
        </div>
        <div className="mcp-request-op">
          <Icon size={15} className="accent-icon" />
          <span>{describeMcpRequest(shown, t)}</span>
        </div>
        {message && (
          <>
            <div className="mcp-request-label faint">{t('assist.mcp.request.message')}</div>
            <pre className="mcp-request-message mono">{message}</pre>
          </>
        )}
      </div>
    </Modal>
  );
}
