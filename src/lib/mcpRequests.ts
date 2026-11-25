/**
 * Outils MCP d'écriture (lot 3 de l'assistant) : une demande d'un assistant de code arrive
 * par le pont du moteur (`src-tauri/src/mcp_bridge.rs`), l'utilisateur la confirme
 * (`McpRequestDialog`), puis elle passe par `actions.ts` comme une opération de Gitsune :
 * verrou du dépôt, notifications, rechargement. La réponse renvoyée à l'assistant reprend ce
 * que l'utilisateur a vu (notifications du dépôt pendant l'opération).
 */
import type { Translate } from '../i18n';
import { useNotifications } from '../store/notifications';
import { throughAgentHold } from '../store/operations';
import { useRepos } from '../store/repos';
import { git } from './actions';
import { backend } from './backend';
import { openRepoPath } from './open';
import type { McpRequest } from './types';
import type { AppNotification } from './notifications';

/** Réponses à l'assistant (en anglais : elles s'adressent au modèle, comme `ai.rs`). */
export const REFUSED = 'The user refused this request in Gitsune.';
const NOT_OPENED = 'Gitsune could not open the repository.';

/** Libellé de l'opération demandée, pour la confirmation. */
export function describeMcpRequest(request: McpRequest, t: Translate): string {
  const a = request.arguments;
  const key = 'assist.mcp.request.tools';
  switch (request.tool) {
    case 'create_branch': {
      const base =
        a.from && a.from !== 'HEAD'
          ? t(`${key}.createBranch`, { name: a.name ?? '', from: a.from })
          : t(`${key}.createBranchHere`, { name: a.name ?? '' });
      return a.checkout === false ? base : `${base} ${t(`${key}.andCheckout`)}`;
    }
    case 'checkout':
      return t(`${key}.checkout`, { branch: a.branch ?? '' });
    case 'commit':
      return t(a.stageAll ? `${key}.commitAll` : `${key}.commit`);
    case 'stash':
      return t(a.includeUntracked ? `${key}.stashUntracked` : `${key}.stash`);
    case 'fetch':
      return t(`${key}.fetch`);
    case 'pull':
      return t(`${key}.pull`);
    case 'push':
      return a.branch ? t(`${key}.push`, { branch: a.branch }) : t(`${key}.pushCurrent`);
    case 'open_repository':
      return t(`${key}.open_repository`);
  }
}

/** Les demandes de ce type s'exécutent sans confirmation (rien n'est modifié). */
export const needsConfirmation = (request: McpRequest) => request.tool !== 'open_repository';

/** Message pour l'assistant : les notifications du dépôt pendant l'opération. */
export function replyText(notes: Pick<AppNotification, 'title' | 'detail'>[], ok: boolean) {
  const lines = notes.map((n) => (n.detail ? `${n.title}: ${n.detail}` : n.title));
  return lines.length ? lines.join('\n') : ok ? 'Done.' : 'Not done.';
}

/** Dépôt présent dans le store (onglet ouvert, informations lues). */
function loaded(root: string): Promise<boolean> {
  const ready = () => !!useRepos.getState().repos[root]?.info;
  if (ready()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const stop = useRepos.subscribe(() => {
      if (ready()) {
        stop();
        clearTimeout(timer);
        resolve(true);
      }
    });
    const timer = setTimeout(() => {
      stop();
      resolve(false);
    }, 15_000);
  });
}

/**
 * Exécute une demande (déjà confirmée) : le dépôt s'ouvre dans un onglet, l'opération passe
 * par `actions.ts`. Réussite : opération faite (vérifiée sur son résultat ou l'état relu) et
 * aucune erreur notifiée.
 */
export async function runMcpRequest(
  request: McpRequest,
): Promise<{ ok: boolean; message: string }> {
  const root = await openRepoPath(request.repository, { readme: false });
  if (!root) return { ok: false, message: NOT_OPENED };
  // Chargé par la vue de son onglet ; sinon (onglet pas encore affiché) ici.
  if (!useRepos.getState().repos[root]) void useRepos.getState().load(root);
  if (!(await loaded(root))) return { ok: false, message: NOT_OPENED };
  const started = Date.now();
  // Demande confirmée : elle passe la tenue d'un agent qui travaille dans la copie de travail
  // (c'est souvent lui qui la fait ; l'attendre bloquerait les deux).
  const done = await throughAgentHold(root, () => perform(request, root));
  const notes = useNotifications
    .getState()
    .items.filter((n) => n.at >= started && (!n.repo || n.repo === root));
  const ok = done && !notes.some((n) => n.kind === 'error');
  return { ok, message: replyText(notes, ok) };
}

/** Opération demandée, par `actions.ts` ; `true` si elle est faite (état relu). */
async function perform(request: McpRequest, root: string): Promise<boolean> {
  const a = request.arguments;
  const repo = () => useRepos.getState().repos[root];
  let done = false;
  switch (request.tool) {
    case 'open_repository':
      done = true;
      break;
    case 'create_branch': {
      const name = a.name ?? '';
      await git.createBranch(root, name, a.from || 'HEAD', a.checkout !== false);
      done = !!repo()?.refs.some((r) => r.kind === 'local' && r.shorthand === name);
      break;
    }
    case 'checkout': {
      const branch = a.branch ?? '';
      await git.checkout(root, branch);
      const head = repo()?.info?.head.branch;
      // Branche distante (origin/x) : extraite sous son nom local.
      done = head === branch || (!!head && branch.endsWith(`/${head}`));
      break;
    }
    case 'commit': {
      if (a.stageAll) {
        const status = repo()?.status ?? (await backend.status(root));
        const files = status.unstaged.map((f) => f.path);
        if (files.length) await git.stage(root, files);
      }
      done = !!(await git.commit(root, a.message ?? '', false));
      break;
    }
    case 'stash':
      done = !!(await git.stashSave(root, a.message ?? '', !!a.includeUntracked, false));
      break;
    case 'fetch':
      done = !!(await git.fetch(root));
      break;
    case 'pull': {
      const before = repo()?.info?.head.commit;
      await git.pull(root);
      const info = repo()?.info;
      done = !!info && (info.head.commit !== before || info.head.behind === 0);
      break;
    }
    case 'push':
      done = await git.push(root, false, a.branch ? { branch: a.branch } : {});
      break;
  }
  return done;
}
