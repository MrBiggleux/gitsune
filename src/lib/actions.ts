/**
 * Opérations Git déclenchées par l'interface : appel au moteur, notification du résultat,
 * puis rechargement du dépôt. Les composants n'appellent pas le moteur directement pour
 * les opérations qui modifient le dépôt.
 */
import { mainRemote } from './mainRemote';
import { t } from '../i18n';
import { isEngineError, type EngineError } from '../i18n/errors';
import { accountFor, remoteAccountsOf, useAccounts } from '../store/accounts';
import { useRepos } from '../store/repos';
import { incidentHint } from '../store/hostStatus';
import { exclusive, type OperationKind } from '../store/operations';
import { touchesUntracked } from './stashScope';
import { protectionOf, pruneOf, pullStrategyOf } from '../store/repoSettings';
import { repoName } from '../store/recent';
import { useSettings } from '../store/settings';
import { fetchTab, refreshTab, useTabStatus } from '../store/tabStatus';
import { useTabs } from '../store/tabs';
import {
  attempt,
  errorText,
  notify,
  progressStep,
  withProgress,
  type ProgressOptions,
} from '../store/toasts';
import { appLog, errorForLog } from './appLog';
import { newPullRequestUrl } from './links';
import { mergeHow } from './mergeHow';
import { openLink } from './openLink';
import { isMergedState, loadMergedPrs, useMergeStates } from '../store/mergeStates';
import { confirm, useUi } from '../store/ui';
import { backend } from './backend';
import { openRepo, openRepoChanges } from './open';
import { useWorktrees } from '../store/worktrees';
import { useAssistant } from '../store/assistant';
import { useCommitPrefill } from '../store/commitPrefill';
import { isTaggedKind } from './flow';
import type {
  AgentKind,
  AssistantPermissionMode,
  AssistantThread,
  AssistantWork,
  SkillRef,
  FlowFinishOptions,
  FlowKind,
  NewWorktree,
  WorktreeInfo,
  IgnoreTarget,
  MergeOutcome,
  PullStrategy,
  RebaseOutcome,
  RebaseTodo,
  InteractiveResult,
  TodoStep,
  RefInfo,
  ResetMode,
  StashOutcome,
} from './types';

/** Destination d'un push : un autre remote que celui de la branche suivie, une autre branche. */
export interface PushTarget {
  remote?: string;
  branch?: string;
}

const repo = (path: string) => useRepos.getState().repos[path];
/**
 * Infos du dépôt : celles du dépôt chargé, sinon celles suivies pour son onglet (action
 * lancée depuis le menu d'un onglet en arrière-plan, jamais affiché).
 */
const infoOf = (path: string) => repo(path)?.info ?? useTabStatus.getState().infos[path];
/**
 * Relecture après une opération : le dépôt chargé, sinon l'état (badges) de son onglet.
 * `statusOnly` : l'opération n'a touché que la copie de travail et l'index, les références
 * ne sont pas relues.
 */
const refresh = (path: string, statusOnly = false) => {
  if (!repo(path)) return refreshTab(path);
  const repos = useRepos.getState();
  return statusOnly ? repos.refreshStatus(path) : repos.refresh(path);
};

/** Remote principal (règle partagée avec le moteur, voir `mainRemote.ts`). */
export { mainRemote };

/** Compte du dépôt pour un remote (par défaut le remote principal). */
export function repoAccount(path: string, remoteName?: string) {
  const remotes = infoOf(path)?.remotes ?? [];
  const remote = remoteName ? remotes.find((r) => r.name === remoteName) : mainRemote(remotes);
  return accountFor(path, remote ?? null);
}

/**
 * Compte du remote principal, une fois les comptes chargés : au lancement, un onglet peut
 * interroger l'hébergeur avant leur lecture (le moteur prendrait alors le compte par défaut).
 */
export async function accountOf(path: string) {
  await useAccounts.getState().ready();
  return repoAccount(path);
}

/** Compte de chaque remote du dépôt, pour une opération qui peut en toucher plusieurs. */
const remoteAccounts = (path: string) => remoteAccountsOf(path, infoOf(path)?.remotes ?? []);

/** Après une fusion, un rebase… : message, et vue des conflits s'il y en a. */
function outcome(path: string, result: MergeOutcome | RebaseOutcome | undefined, what: string) {
  if (!result) return;
  if (result === 'conflicts') {
    notify.error(t('repo.actions.conflictsToResolve', { what }), undefined, { path });
    useRepos.getState().setView(path, { kind: 'conflicts', file: null });
  } else if (result === 'up-to-date') notify.info(t('repo.actions.upToDate'), undefined, { path });
  else notify.success(t('repo.actions.finished', { what }), undefined, { path });
}

/**
 * Opération que des hooks peuvent refuser (`pre-merge-commit`, `commit-msg`, `pre-rebase`) :
 * en cas de refus, la sortie du hook s'affiche et l'on peut continuer sans hooks
 * (`--no-verify`). Une fusion refusée reste en cours : on la valide alors directement.
 */
async function hooked(
  path: string,
  title: string,
  what: string,
  action: (noVerify: boolean) => Promise<MergeOutcome | RebaseOutcome>,
) {
  try {
    const result = await action(false);
    await refresh(path);
    outcome(path, result, what);
  } catch (error) {
    await refresh(path);
    if (isEngineError(error) && error.code === 'hookFailed') offerSkipHooks(error, retry);
    else notify.error(title, error, { path });
  }
  async function retry() {
    const inMerge = repo(path)?.info?.state === 'merge';
    const result = await run(path, title, () =>
      inMerge ? backend.continueOperation(path, null, true) : action(true),
    );
    outcome(path, result, what);
  }
}

/** Hook bloquant : sa sortie, et la possibilité de continuer sans les hooks. */
function offerSkipHooks(error: EngineError, retry: () => void | Promise<void>) {
  const output = (error.detail ?? '').trim();
  confirm({
    title: t('hooks.refused', { name: error.subject ?? 'hook' }),
    message: [
      t('hooks.refusedMessage'),
      output && `\n${output.length > 800 ? `…${output.slice(-800)}` : output}`,
    ]
      .filter(Boolean)
      .join('\n'),
    confirm: t('hooks.continueWithoutHooks'),
    danger: true,
    onConfirm: retry,
  });
}

/**
 * Opération refusée parce qu'elle écraserait des modifications locales (le moteur ne
 * touche alors à rien) : propose de les mettre en stash, de relancer l'opération, puis de
 * les réappliquer (pop). Si l'opération laisse des conflits, le stash est gardé.
 */
function offerStash(path: string, error: EngineError, retry: () => Promise<unknown>) {
  const files = (error.subject ?? '').split(', ').filter(Boolean);
  confirm({
    title: t('repo.actions.localChanges.title'),
    message: [t('repo.actions.localChanges.message'), '', ...files.map((f) => `• ${f}`)].join('\n'),
    confirm: t('repo.actions.localChanges.stashAndRetry'),
    onConfirm: async () => {
      // Non suivis seulement si l'un des fichiers en cause l'est : un dossier non suivi
      // (cache d'outil non ignoré) pris pour rien rend le stash très lent.
      const stashed = await run(path, t('repo.actions.localChanges.stashFailed'), () =>
        backend.stashSave(
          path,
          t('repo.actions.localChanges.stashMessage'),
          touchesUntracked(repo(path)?.status?.unstaged, files),
        ),
      );
      if (!stashed) return;
      // Des fichiers n'ont pas été pris : l'opération serait refusée de nouveau. Le stash
      // est gardé, les fichiers restants signalés.
      if (stashed.remainingCount > 0) {
        notify.info(
          t('repo.actions.stashRemaining', { count: stashed.remainingCount }),
          stashed.remaining.join('\n'),
          { path },
        );
        return;
      }
      await retry();
      if (infoOf(path)?.state === 'clean') await git.stashApply(path, 0, true);
      else notify.info(t('repo.actions.localChanges.stashKept'), undefined, { path });
    },
  });
}

/** Lance `call` ; un refus pour modifications locales propose `offerStash` (puis `retry`). */
function guarded<T>(path: string, call: () => Promise<T>, retry: () => Promise<unknown>) {
  return call().catch((error: unknown) => {
    if (isEngineError(error) && error.code === 'localChangesWouldBeOverwritten')
      offerStash(path, error, retry);
    throw error;
  });
}

/** Erreurs de la phase réseau d'un pull (récupération auprès du remote). */
const NETWORK_ERRORS = new Set([
  'network',
  'transportInterrupted',
  'timeout',
  'authFailed',
  'sshKey',
  'sshHostKey',
  'certificate',
  'remoteNotFound',
  'missingToken',
  'tokenRejected',
]);

type FailureStage = 'fetch' | 'merge' | 'rebase' | 'hook';

/** Étape d'un pull en échec, d'après le code de l'erreur. */
function pullStage(error: unknown, rebase: boolean): FailureStage {
  if (isEngineError(error)) {
    if (error.code === 'hookFailed') return 'hook';
    if (NETWORK_ERRORS.has(error.code)) return 'fetch';
  }
  return rebase ? 'rebase' : 'merge';
}

/**
 * Message d'une branche protégée (paramètres du dépôt), ajouté avant une confirmation de
 * poussée forcée ou de suppression ; `null` si la branche n'est pas protégée.
 */
function protectedWarning(path: string, refname: string, name: string) {
  const pattern = protectionOf(path, refname);
  return pattern ? t('repoSettings.protection.warning', { name, pattern }) : null;
}

/** Message d'échec précédé de l'étape (« Récupération (fetch) : … »). */
function failureAt(stage: FailureStage, error: unknown, path?: string) {
  const name = isEngineError(error) ? (error.subject ?? 'hook') : 'hook';
  const message = t('repo.actions.failedStep', {
    step: t(`repo.actions.steps.${stage}`, { name }),
    message: errorText(error),
  });
  // Échec réseau pendant un incident de l'hébergeur : on le dit (dernier état lu).
  return withIncident(stage === 'fetch' ? path : undefined, message);
}

/** `message`, suivi de l'incident signalé par l'hébergeur du dépôt `path` s'il y en a un. */
function withIncident(path: string | undefined, message: string) {
  const hint = path ? incidentHint(path) : null;
  return hint ? `${message}\n${hint}` : message;
}

/** `exclusive` sans résultat (confirmations, opérations qui ne rendent rien). */
const exclusiveVoid = (path: string, kind: OperationKind, action: () => Promise<unknown>) =>
  exclusive(path, kind, action).then(() => undefined);

/** `statusOnly` : voir `refresh` (indexer, désindexer, abandonner, `.gitignore`). */
async function run<T>(path: string, title: string, action: () => Promise<T>, statusOnly = false) {
  const result = await attempt(title, action, { path });
  await refresh(path, statusOnly);
  return result;
}

export const git = {
  async fetch(path: string, quiet = false) {
    return exclusive(
      path,
      'fetch',
      async () => {
        // `fetch.prune` du dépôt (sinon de la configuration globale, sinon activé).
        const options = {
          prune: pruneOf(path),
          accountId: repoAccount(path),
          remoteAccounts: remoteAccounts(path),
          engine: useSettings.getState().gitEngine,
        };
        const result = quiet
          ? await backend.fetch(path, options, `auto-${Date.now()}`).then(
              () => true,
              (error: unknown) => {
                // Récupération automatique : pas de notification, mais une trace au journal.
                appLog.warn(`récupération automatique [${path}] : ${errorForLog(error)}`);
                return undefined;
              },
            )
          : await withProgress(
              t('repo.actions.fetching'),
              t('repo.actions.fetched'),
              async (opId) => {
                await backend.fetch(path, options, opId);
                return true;
              },
              {
                path,
                describe: (error) => failureAt('fetch', error, path),
                failedTitle: t('repo.actions.fetchFailed'),
              },
            );
        if (result) useRepos.getState().patch(path, { lastFetch: Date.now() });
        await refresh(path);
      },
      quiet,
    );
  },

  /**
   * Fetch de plusieurs dépôts ouverts en onglets (tous, ou ceux d'un groupe), l'un après
   * l'autre pour ne pas saturer le réseau. Une seule notification : avancement dépôt par
   * dépôt, puis bilan (les échecs, détaillés, n'arrêtent pas les suivants).
   */
  async fetchTabs(paths: string[]) {
    const list = [...new Set(paths)];
    if (!list.length) return;
    const failures: { path: string; error: unknown }[] = [];
    // Nom de l'onglet (renommé ou non), comme dans la barre d'onglets.
    const name = (path: string) => useTabs.getState().aliases[path] ?? repoName(path);
    const options: ProgressOptions = {
      describe: () =>
        failures
          .map(({ path, error }) => `${name(path)} : ${failureAt('fetch', error, path)}`)
          .join('\n'),
    };
    await withProgress(
      t('repo.actions.fetchingTabs', { count: list.length }),
      (count: number) => t('repo.actions.fetchedTabs', { count }),
      async (opId) => {
        let done = 0;
        for (const [i, path] of list.entries()) {
          progressStep(opId, `${name(path)} (${i + 1}/${list.length})`, i / list.length);
          try {
            if (!(await fetchTab(path, `${opId}-${i}`))) continue;
            done++;
            useRepos.getState().patch(path, { lastFetch: Date.now() });
            // Onglet affiché : graphe et branches relus ; les autres, à leur activation.
            const active = useTabs.getState();
            if (active.tabs.find((tab) => tab.id === active.activeId)?.path === path)
              await refresh(path);
          } catch (error) {
            failures.push({ path, error });
          }
        }
        if (failures.length) {
          options.failedTitle = t('repo.actions.fetchTabsFailed', {
            count: failures.length,
            total: list.length,
          });
          throw failures[0].error;
        }
        return done;
      },
      options,
    );
  },

  /** Récupère un seul remote (menu contextuel d'un remote). */
  async fetchRemote(path: string, remote: string) {
    return exclusive(path, 'fetch', async () => {
      await withProgress(
        t('repo.actions.fetching'),
        t('repo.actions.fetched'),
        (opId) =>
          backend.fetch(
            path,
            {
              remote,
              prune: pruneOf(path),
              accountId: repoAccount(path, remote),
              engine: useSettings.getState().gitEngine,
            },
            opId,
          ),
        {
          path,
          describe: (error) => failureAt('fetch', error, path),
          failedTitle: t('repo.actions.fetchFailed'),
        },
      );
      await refresh(path);
    });
  },

  /**
   * Pull selon `strategy`, par défaut celle du dépôt (`pull.rebase`, `pull.ff=only`), sinon
   * le réglage global. En avance rapide seulement, des branches divergentes donnent une
   * erreur claire (`notFastForward`), sans fusion ni rebase.
   */
  async pull(path: string, strategy: PullStrategy = pullStrategyOf(path), noVerify = false) {
    return exclusive(path, 'pull', async () => {
      const rebase = strategy === 'rebase';
      const ffOnly = strategy === 'ff-only';
      let refused: EngineError | null = null;
      // Compte du remote réellement suivi par la branche (« upstream/x » : upstream), pas
      // forcément origin.
      const tracked = infoOf(path)?.head.upstream?.split('/')[0];
      // Option « fetch avec pull et push » : tous les remotes, dans la même opération.
      const fetchAll = useSettings.getState().fetchOnSync;
      const result = await withProgress<MergeOutcome>(
        rebase
          ? t('repo.actions.pullingRebase')
          : ffOnly
            ? t('repo.actions.pullingFfOnly')
            : t('repo.actions.pulling'),
        (r) =>
          r === 'up-to-date'
            ? t('repo.actions.upToDate')
            : r === 'conflicts'
              ? t('repo.actions.pullConflicts')
              : t('repo.actions.branchUpToDate'),
        (opId) =>
          guarded(
            path,
            () =>
              backend.pull(
                path,
                {
                  rebase,
                  ffOnly,
                  accountId: repoAccount(path, tracked),
                  remoteAccounts: remoteAccounts(path),
                  noVerify,
                  fetchAll,
                  prune: pruneOf(path),
                  engine: useSettings.getState().gitEngine,
                },
                opId,
              ),
            () => git.pull(path, strategy, noVerify),
          ).catch((error: unknown) => {
            if (isEngineError(error) && error.code === 'hookFailed') refused = error;
            throw error;
          }),
        // L'échec dit à quelle étape : récupération (réseau), fusion / rebase, ou hook.
        {
          path,
          describe: (error) => failureAt(pullStage(error, rebase), error, path),
          failedTitle: t('repo.actions.pullFailed'),
        },
      );
      // Récupération faite même si la fusion a échoué ensuite (conflits) : seul un résultat
      // la garantit, pas un échec (qui peut venir du réseau).
      if (result && fetchAll) useRepos.getState().patch(path, { lastFetch: Date.now() });
      if (result === 'conflicts')
        useRepos.getState().setView(path, { kind: 'conflicts', file: null });
      await refresh(path);
      // Hook de fusion ou pre-rebase bloquant : continuer sans hooks.
      const hookError = refused as EngineError | null;
      if (hookError) {
        offerSkipHooks(hookError, async () => {
          if (infoOf(path)?.state === 'merge') {
            await git.continueOperation(path, null);
          } else await git.pull(path, strategy, true);
        });
      }
    });
  },

  /**
   * Pousse la branche courante, ou `to.branch`, vers son remote (celui de sa branche suivie)
   * ou `to.remote`. `true` si l'envoi est fait sans attendre de confirmation.
   */
  async push(path: string, force = false, to: PushTarget = {}): Promise<boolean> {
    const head = infoOf(path)?.head;
    const branch = to.branch ?? head?.branch;
    if (!head || !branch) {
      notify.error(t('repo.actions.pushDetached'), undefined, { path });
      return false;
    }
    const other =
      branch === head.branch
        ? null
        : repo(path)?.refs.find((r) => r.kind === 'local' && r.shorthand === branch);
    const upstream = other ? other.upstream : head.upstream;
    // Vers un autre remote que celui de la branche suivie : écart inconnu (le serveur
    // refusera un envoi qui n'est pas une avance rapide).
    const onUpstream = !to.remote || !upstream || upstream.startsWith(`${to.remote}/`);
    const behind = onUpstream ? (other ? other.behind : head.behind) : 0;
    const shown = onUpstream ? upstream : null;
    const send = async (forced: boolean, noVerify = false) => {
      let refused: EngineError | null = null;
      const pushed = await exclusive(path, 'push', () =>
        withProgress(
          to.remote
            ? t(forced ? 'repo.actions.forcePushingTo' : 'repo.actions.pushingTo', {
                branch,
                remote: to.remote,
              })
            : t(forced ? 'repo.actions.forcePushing' : 'repo.actions.pushing', { branch }),
          t('repo.actions.pushed'),
          (opId) =>
            backend
              .push(
                path,
                {
                  remote: to.remote,
                  branch: to.branch,
                  force: forced,
                  tags: false,
                  accountId: repoAccount(path, to.remote),
                  remoteAccounts: remoteAccounts(path),
                  noVerify,
                },
                opId,
              )
              .then(() => true)
              .catch((error: unknown) => {
                if (isEngineError(error) && error.code === 'hookFailed') refused = error;
                throw error;
              }),
          {
            path,
            failedTitle: t('repo.actions.pushFailed'),
            describe: (error) => withIncident(path, errorText(error)),
          },
        ),
      );
      // Option « fetch avec pull et push » : récupération discrète après l'envoi (un échec
      // va au journal, l'envoi est fait) ; elle relit le dépôt elle-même.
      if (pushed && useSettings.getState().fetchOnSync) await git.fetch(path, true);
      else await refresh(path);
      // Hook pre-push bloquant : on propose de pousser quand même (--no-verify).
      const hookError = refused as EngineError | null;
      if (hookError) {
        const output = (hookError.detail ?? '').trim();
        confirm({
          title: t('hooks.prePushRefused'),
          message: [
            t('hooks.prePushRefusedMessage'),
            output && `\n${output.length > 800 ? `…${output.slice(-800)}` : output}`,
          ]
            .filter(Boolean)
            .join('\n'),
          confirm: t('hooks.pushWithoutHooks'),
          danger: true,
          onConfirm: () => void send(forced, true),
        });
      }
      return !!pushed && !hookError;
    };
    if (force || behind > 0) {
      // Branche protégée (paramètres du dépôt), locale ou distante : avertissement en tête.
      const guard =
        protectedWarning(path, `refs/heads/${branch}`, branch) ??
        (shown ? protectedWarning(path, `refs/remotes/${shown}`, shown) : null);
      const message = force
        ? t('repo.actions.forcePushMessage', {
            upstream: shown ?? t('repo.actions.remoteBranch'),
            branch,
          })
        : t('repo.actions.behindMessage', {
            upstream: shown ?? t('repo.actions.remoteBranch'),
            count: behind,
          });
      confirm({
        title: guard
          ? t('repoSettings.protection.forcePushTitle', { name: branch })
          : t('repo.actions.forcePushTitle'),
        message: guard ? `${guard}\n\n${message}` : message,
        confirm: guard ? t('repoSettings.protection.forceAnyway') : t('repo.actions.force'),
        danger: true,
        onConfirm: () => void send(true),
      });
      return false;
    }
    return send(false);
  },

  /**
   * Crée une pull request de `branch` sur `remoteName` : page de création de l'hébergeur,
   * après avoir poussé la branche locale si elle n'y est pas encore (ou en avance sur elle ;
   * `push: false` pour une branche distante, prise telle qu'elle est sur le serveur).
   */
  async createPullRequest(path: string, branch: string, remoteName: string, push = true) {
    const hosted = infoOf(path)?.remotes.find((r) => r.name === remoteName)?.hosted;
    if (!hosted) return;
    const refs = repo(path)?.refs ?? [];
    const local = refs.find((r) => r.kind === 'local' && r.shorthand === branch);
    // Nom de la branche sur ce remote : celui de la branche suivie si elle y est.
    const tracked =
      local?.upstream && !local.upstreamGone && local.upstream.startsWith(`${remoteName}/`)
        ? local.upstream.slice(remoteName.length + 1)
        : null;
    const source = tracked ?? branch;
    const published = refs.some(
      (r) => r.kind === 'remote' && r.shorthand === `${remoteName}/${source}`,
    );
    const ahead = tracked !== null && (local?.ahead ?? 0) > 0;
    if (push && local && (!published || ahead)) {
      const pushed = await git.push(path, false, { remote: remoteName, branch });
      if (!pushed) return;
    }
    const url = newPullRequestUrl(hosted, source);
    if (url) await openLink(url);
  },

  /**
   * Termine la branche Git Flow `branch` (feature, bugfix : dans develop ; release, hotfix :
   * aussi dans la production, avec un tag) : notification, relecture, et vue des conflits
   * s'il y en a.
   */
  async flowFinish(path: string, kind: FlowKind, branch: string, options: FlowFinishOptions) {
    return exclusive(path, 'merge', async () => {
      const config = repo(path)?.flow;
      if (!config) return;
      const into = isTaggedKind(kind)
        ? t('dialogs.flow.intoBoth', { master: config.master, develop: config.develop })
        : config.develop;
      const name = branch.slice(config.prefixes[kind].length);
      const result = await attempt(t('dialogs.flow.finishFailed'), () =>
        backend.flowFinish(path, kind, name, options),
      );
      await refresh(path);
      if (result === 'conflicts') {
        notify.error(t('dialogs.flow.conflicts', { branch }), undefined, { path });
        useRepos.getState().setView(path, { kind: 'conflicts', file: null });
      } else if (result) {
        notify.success(
          t('dialogs.flow.finished', { branch }),
          t('dialogs.flow.mergedInto', { into }),
          { path },
        );
      }
    });
  },

  /**
   * Met les fichiers `files` dans l'état de `rev` (index et copie de travail), comme
   * `git checkout <rev> -- fichiers` : préparation d'un hotfix depuis une comparaison.
   */
  async checkoutFiles(path: string, rev: string, files: string[]) {
    return exclusive(path, 'checkout', async () => {
      const done = await run(path, t('compare.extractFailed'), () =>
        backend.checkoutFiles(path, rev, files).then(() => true),
      );
      if (done) {
        notify.success(
          t('compare.extracted', { count: files.length }),
          t('compare.extractedFrom', { rev }),
          { path },
        );
      }
      return !!done;
    });
  },

  async pushTags(path: string) {
    return exclusive(path, 'push', async () => {
      await withProgress(
        t('repo.actions.pushingTags'),
        t('repo.actions.tagsPushed'),
        (opId) =>
          backend.push(
            path,
            {
              force: false,
              tags: true,
              accountId: repoAccount(path),
              remoteAccounts: remoteAccounts(path),
            },
            opId,
          ),
        { path },
      );
      await refresh(path);
    });
  },

  checkout: (path: string, ref: string): Promise<void | undefined> =>
    exclusive(path, 'checkout', () =>
      run(path, t('repo.actions.checkoutFailed'), () =>
        guarded(
          path,
          () => backend.checkout(path, ref),
          () => git.checkout(path, ref),
        ),
      ),
    ),

  checkoutCommit: (path: string, id: string): Promise<void | undefined> =>
    exclusive(path, 'checkout', () =>
      run(path, t('repo.actions.checkoutFailed'), () =>
        guarded(
          path,
          () => backend.checkoutCommit(path, id),
          () => git.checkoutCommit(path, id),
        ),
      ),
    ),

  async checkoutRef(path: string, ref: RefInfo) {
    if (ref.kind === 'local' && ref.isHead) return;
    if (ref.kind === 'tag') return git.checkoutCommit(path, ref.target);
    await git.checkout(path, ref.shorthand);
  },

  /** Crée un worktree (branche existante ou nouvelle) et l'ouvre dans un onglet si `open`. */
  async addWorktree(path: string, worktree: NewWorktree, open: boolean) {
    const info = await run(path, t('worktrees.addFailed'), () =>
      backend.addWorktree(path, worktree),
    );
    await useWorktrees.getState().load(path);
    if (!info) return;
    notify.success(t('worktrees.added', { branch: worktree.branch }), info.path, { path });
    if (open) await openRepo(info.path);
  },

  /**
   * Supprime un worktree (son dossier ; la branche reste). Confirmation, puis une seconde,
   * explicite, s'il a des modifications non commitées (elles seraient perdues).
   */
  removeWorktree(path: string, worktree: WorktreeInfo) {
    const label = worktree.branch ?? worktree.name;
    const done = async (force: boolean) => {
      try {
        await backend.removeWorktree(path, worktree.name, force);
      } catch (error) {
        if (!force && isEngineError(error) && error.code === 'worktreeHasChanges') {
          confirm({
            title: t('worktrees.dirtyTitle', { name: label }),
            message: t('worktrees.dirtyMessage'),
            confirm: t('worktrees.removeAnyway'),
            danger: true,
            onConfirm: () => done(true),
          });
          return;
        }
        notify.error(t('worktrees.removeFailed'), error, { path });
        return;
      }
      // Son onglet, s'il est ouvert, n'a plus de dossier.
      const tabs = useTabs.getState();
      for (const tab of tabs.tabs.filter((tab) => tab.path === worktree.path)) tabs.close(tab.id);
      notify.success(t('worktrees.removed', { name: label }), undefined, { path });
      await useWorktrees.getState().load(path);
      await refresh(path);
    };
    confirm({
      title: t('worktrees.removeTitle', { name: label }),
      message: worktree.missing
        ? t('worktrees.removeMissingMessage')
        : t('worktrees.removeMessage', { path: worktree.path }),
      confirm: t('common.delete'),
      danger: true,
      onConfirm: () => done(false),
    });
  },

  async lockWorktree(path: string, worktree: WorktreeInfo, locked: boolean) {
    await attempt(t('worktrees.lockFailed'), () =>
      backend.lockWorktree(path, worktree.name, locked, locked ? 'gitsune' : null),
    );
    await useWorktrees.getState().load(path);
  },

  async pruneWorktrees(path: string) {
    const count = await attempt(t('worktrees.pruneFailed'), () => backend.pruneWorktrees(path));
    if (count !== undefined) notify.success(t('worktrees.pruned', { count }), undefined, { path });
    await useWorktrees.getState().load(path);
  },

  createBranch: (path: string, name: string, from: string, checkout: boolean) =>
    run(path, t('repo.actions.createBranchFailed'), async () => {
      // Branche créée même si son extraction est refusée : on réessaie l'extraction seule.
      await guarded(
        path,
        () => backend.createBranch(path, name, from, checkout),
        () => git.checkout(path, name),
      );
      notify.success(t('repo.actions.branchCreated', { name }), undefined, { path });
    }),

  /**
   * Supprime des branches locales d'un coup (nettoyage) : `force` pour celles qui ne sont
   * pas fusionnées (`-D`). Une seule notification ; les échecs (branche ouverte dans un
   * worktree…) sont signalés, les autres suppressions faites quand même.
   */
  async pruneBranches(path: string, branches: { name: string; force: boolean }[]) {
    if (!branches.length) return;
    return exclusive(path, 'prune', async () => {
      const deleted: string[] = [];
      const failed: { name: string; error: unknown }[] = [];
      for (const { name, force } of branches) {
        try {
          await backend.deleteBranch(path, name, force);
          deleted.push(name);
        } catch (error) {
          failed.push({ name, error });
        }
      }
      await refresh(path);
      if (deleted.length)
        notify.success(t('dialogs.prune.done', { count: deleted.length }), deleted.join('\n'), {
          path,
        });
      if (failed.length)
        notify.error(
          t('dialogs.prune.failed', { count: failed.length, name: failed[0].name }),
          failed[0].error,
          { path },
        );
    });
  },

  deleteBranch(path: string, ref: RefInfo) {
    // Branche protégée (paramètres du dépôt) : avertissement en tête de la confirmation.
    const guard = protectedWarning(path, ref.name, ref.shorthand);
    if (ref.kind === 'remote') {
      const [remote, ...rest] = ref.shorthand.split('/');
      const branch = rest.join('/');
      const message = t('repo.actions.deleteRemoteMessage', { branch, remote });
      confirm({
        title: guard
          ? t('repoSettings.protection.deleteTitle', { name: ref.shorthand })
          : t('repo.actions.deleteRemoteTitle'),
        message: guard ? `${guard}\n\n${message}` : message,
        confirm: guard ? t('repoSettings.protection.deleteAnyway') : t('repo.actions.delete'),
        danger: true,
        onConfirm: () =>
          run(path, t('repo.actions.deleteFailed'), async () => {
            await backend.deleteRemoteBranch(path, remote, branch, repoAccount(path, remote));
            notify.success(t('repo.actions.branchDeleted', { name: ref.shorthand }), undefined, {
              path,
            });
          }).then(() => undefined),
      });
      return;
    }
    // Branche distante suivie (encore présente) : proposée à la suppression, case décochée.
    const upstream =
      ref.upstream && !ref.upstreamGone
        ? repo(path)?.refs.find((r) => r.kind === 'remote' && r.shorthand === ref.upstream)
        : undefined;
    const [remote, ...rest] = upstream?.shorthand.split('/') ?? [];
    const remoteBranch = rest.join('/');
    confirm({
      title: guard
        ? t('repoSettings.protection.deleteTitle', { name: ref.shorthand })
        : t('repo.actions.deleteBranchTitle', { name: ref.shorthand }),
      message: guard
        ? `${guard}\n\n${t('repo.actions.deleteBranchMessage')}`
        : t('repo.actions.deleteBranchMessage'),
      confirm: guard ? t('repoSettings.protection.deleteAnyway') : t('repo.actions.delete'),
      danger: true,
      option: t('repo.actions.deleteBranchForce'),
      secondOption:
        upstream &&
        t(
          protectionOf(path, upstream.name)
            ? 'repo.actions.deleteUpstreamProtected'
            : 'repo.actions.deleteUpstream',
          { name: upstream.shorthand },
        ),
      onConfirm: async (force, withUpstream) => {
        // Locale d'abord, puis la branche distante (seulement si la locale est supprimée).
        const finish = async () => {
          if (!upstream || !withUpstream) {
            notify.success(t('repo.actions.branchDeleted', { name: ref.shorthand }), undefined, {
              path,
            });
            return;
          }
          // Opération réseau : notification de progression, remplacée par le succès ou l'erreur.
          await withProgress(
            t('repo.actions.deletingUpstream', { name: upstream.shorthand }),
            t('repo.actions.branchesDeleted', { name: ref.shorthand, remote: upstream.shorthand }),
            () => backend.deleteRemoteBranch(path, remote, remoteBranch, repoAccount(path, remote)),
            { path, failedTitle: t('repo.actions.deleteUpstreamFailed') },
          );
          await refresh(path);
        };
        try {
          await backend.deleteBranch(path, ref.shorthand, force);
        } catch (error) {
          await refresh(path);
          // Non fusionnée dans la branche courante (`-d`) : on propose de forcer (`-D`).
          if (isEngineError(error) && error.code === 'notMerged')
            confirm({
              title: t('repo.actions.forceDeleteTitle', { name: ref.shorthand }),
              message: t('repo.actions.forceDeleteMessage', { name: ref.shorthand }),
              confirm: t('repo.actions.forceDelete'),
              danger: true,
              onConfirm: async () => {
                const deleted = await run(path, t('repo.actions.deleteFailed'), async () => {
                  await backend.deleteBranch(path, ref.shorthand, true);
                  return true;
                });
                if (deleted) await finish();
              },
            });
          else notify.error(t('repo.actions.deleteFailed'), error, { path });
          return;
        }
        await refresh(path);
        await finish();
      },
    });
  },

  /**
   * Propose de supprimer une branche dont la branche suivie a disparu (après le retour sur
   * la branche principale, ou depuis son menu). On vérifie d'abord comment elle a été
   * fusionnée : classique, squash, rebase (moteur) ou pull request fusionnée (hébergeur).
   */
  async offerDeleteMerged(path: string, branch: string, into: string) {
    // État à jour (le cache peut dater d'avant le pull) et PR fusionnée, si connue.
    loadMergedPrs(path);
    const state = await backend.mergeStates(path, [branch], into).then(
      (results) => results[0]?.state,
      () => undefined,
    );
    const pr = useMergeStates.getState().mergedPrs[path]?.[branch];
    const remove = (force: boolean) =>
      run(path, t('repo.actions.deleteFailed'), async () => {
        await backend.deleteBranch(path, branch, force);
        notify.success(t('repo.actions.branchDeleted', { name: branch }), undefined, { path });
      }).then(() => undefined);

    if (isMergedState(state, pr)) {
      // Commits introuvables malgré une PR fusionnée (PR retouchée avant la fusion…) :
      // on le dit, rien ne doit disparaître en silence.
      const missing = state?.status === 'not-merged' ? state.unmergedCommits : 0;
      const how = mergeHow(t, state, pr);
      confirm({
        title: t('repo.actions.deleteMergedTitle', { name: branch }),
        message: [
          t('repo.actions.deleteMergedKnown', { name: branch, into, how }),
          missing > 0 && t('repo.actions.deleteMergedMissing', { count: missing, into }),
        ]
          .filter(Boolean)
          .join(' '),
        confirm: t('repo.actions.delete'),
        danger: missing > 0,
        // Squash, rebase ou PR : les commits de la branche ne sont pas des ancêtres de la
        // branche principale, et Git refuse alors la suppression sans la forcer, alors que
        // leurs modifications y sont déjà. Seule une fusion classique s'en passe.
        onConfirm: () => remove(state?.status !== 'merged'),
      });
      return;
    }
    confirm({
      title: t('repo.actions.deleteUnmergedTitle', { name: branch }),
      message: state
        ? t('repo.actions.deleteUnmergedCount', {
            name: branch,
            into,
            count: state.unmergedCommits,
          })
        : t('repo.actions.deleteUnmergedMessage', { name: branch, into }),
      confirm: t('repo.actions.deleteAnyway'),
      danger: true,
      onConfirm: () => remove(true),
    });
  },

  merge: (path: string, ref: string, noFastForward = false): Promise<void> =>
    exclusiveVoid(path, 'merge', () =>
      hooked(path, t('repo.actions.mergeFailed'), t('repo.actions.mergeOf', { ref }), (noVerify) =>
        guarded(
          path,
          () => backend.merge(path, ref, { noFastForward, noVerify }),
          () => git.merge(path, ref, noFastForward),
        ),
      ),
    ),

  rebase: (path: string, onto: string): Promise<void> =>
    exclusiveVoid(path, 'merge', () =>
      hooked(
        path,
        t('repo.actions.rebaseFailed'),
        t('repo.actions.rebaseOnto', { ref: onto }),
        (noVerify) =>
          guarded(
            path,
            () => backend.rebase(path, onto, noVerify),
            () => git.rebase(path, onto),
          ),
      ),
    ),

  /**
   * Rebase interactif, calculé en mémoire par le moteur : la branche est réécrite d'un coup,
   * ou rien n'est touché si un commit ne s'applique plus (résultat `conflict`, montré par
   * le dialogue, qui reste ouvert). Un hook refusé propose de continuer sans les hooks ;
   * des modifications locales gênantes, un stash puis une nouvelle tentative.
   */
  interactiveRebase(
    path: string,
    todo: RebaseTodo,
    steps: TodoStep[],
    noVerify = false,
  ): Promise<InteractiveResult | null> {
    const retry = (skipHooks: boolean) => git.interactiveRebase(path, todo, steps, skipHooks);
    const work = exclusive(path, 'merge', async () => {
      try {
        const result = await guarded(
          path,
          () => backend.interactiveRebase(path, todo.base, todo.head, steps, noVerify),
          () => retry(noVerify),
        );
        await refresh(path);
        if (result.outcome === 'done') {
          const ui = useUi.getState();
          if (ui.dialog?.kind === 'interactive-rebase' && ui.dialog.path === path) ui.close();
          const pushed = todo.commits.some((c) => c.pushed);
          notify.success(
            t('rebase.done', { count: result.rewritten }),
            pushed ? t('rebase.forcePush') : t('rebase.undoHint'),
            { path },
          );
        } else if (result.outcome === 'unchanged')
          notify.info(t('rebase.unchanged'), undefined, { path });
        return result;
      } catch (error) {
        await refresh(path);
        if (isEngineError(error) && error.code === 'hookFailed')
          offerSkipHooks(error, () => void retry(true));
        else if (!(isEngineError(error) && error.code === 'localChangesWouldBeOverwritten'))
          notify.error(t('rebase.failed'), error, { path });
        return null;
      }
    });
    // Dépôt occupé par une autre opération : `exclusive` le signale et ne lance rien.
    return work.then((result) => result ?? null);
  },

  async cherryPick(path: string, id: string): Promise<void> {
    return exclusive(path, 'merge', async () => {
      const result = await run(path, t('repo.actions.cherryPickFailed'), () =>
        guarded(
          path,
          () => backend.cherryPick(path, id),
          () => git.cherryPick(path, id),
        ),
      );
      outcome(path, result, t('repo.actions.cherryPick'));
    });
  },

  async revert(path: string, id: string): Promise<void> {
    return exclusive(path, 'merge', async () => {
      const result = await run(path, t('repo.actions.revertFailed'), () =>
        guarded(
          path,
          () => backend.revert(path, id),
          () => git.revert(path, id),
        ),
      );
      outcome(path, result, t('repo.actions.revert'));
    });
  },

  reset(path: string, id: string, mode: ResetMode) {
    confirm({
      title: t('repo.actions.resetTitle', { id: id.slice(0, 7), mode }),
      message: t(`repo.actions.resetModes.${mode}`),
      confirm: t('repo.actions.resetConfirm'),
      danger: mode === 'hard',
      onConfirm: () =>
        exclusiveVoid(path, 'reset', () =>
          run(path, t('repo.actions.resetFailed'), () => backend.reset(path, id, mode)),
        ),
    });
  },

  continueOperation: (path: string, message: string | null) =>
    exclusiveVoid(path, 'merge', () =>
      hooked(path, t('repo.actions.continueFailed'), t('repo.actions.operation'), (noVerify) =>
        backend.continueOperation(path, message, noVerify),
      ),
    ),

  abortOperation(path: string) {
    confirm({
      title: t('repo.actions.abortTitle'),
      message: t('repo.actions.abortMessage'),
      confirm: t('repo.actions.abortConfirm'),
      danger: true,
      onConfirm: () =>
        exclusiveVoid(path, 'merge', () =>
          run(path, t('repo.actions.abortFailed'), async () => {
            await backend.abortOperation(path);
            notify.info(t('repo.actions.aborted'), undefined, { path });
            useRepos.getState().setView(path, { kind: 'graph' });
          }),
        ),
    });
  },

  async skipRebaseStep(path: string) {
    return exclusive(path, 'merge', async () => {
      const result = await run(path, t('repo.actions.skipFailed'), () =>
        backend.skipRebaseStep(path),
      );
      outcome(path, result, t('repo.actions.rebase'));
    });
  },

  stash: (path: string) => useUi.getState().open({ kind: 'stash', path }),

  /**
   * Met les modifications en cours dans un stash (`keep` : elles restent aussi dans la copie
   * de travail). Notification pendant l'opération (des milliers de fichiers non suivis
   * peuvent prendre du temps), puis ce que le stash contient ; les fichiers qu'il n'a pas
   * pris (restés dans les changements en cours) sont signalés, jamais perdus en silence.
   */
  async stashSave(path: string, message: string, includeUntracked: boolean, keep: boolean) {
    return exclusive(path, 'stash', async () => {
      const result = await withProgress(
        t('repo.actions.stashing'),
        (done: StashOutcome) =>
          t(done.kept ? 'repo.actions.stashedKept' : 'repo.actions.stashed', {
            count: done.files + done.untracked,
          }),
        () => backend.stashSave(path, message, includeUntracked, keep),
        { path, failedTitle: t('dialogs.stash.failed') },
      );
      if (result && result.remainingCount > 0) {
        const more = result.remainingCount - result.remaining.length;
        notify.info(
          t('repo.actions.stashRemaining', { count: result.remainingCount }),
          [
            ...result.remaining,
            ...(more > 0 ? [t('repo.actions.stashRemainingMore', { count: more })] : []),
          ].join('\n'),
          { path },
        );
      }
      await refresh(path);
      return result;
    });
  },

  async stashApply(path: string, index: number, pop: boolean) {
    return exclusive(path, 'stash', async () => {
      const result = await run(path, t('repo.actions.stashApplyFailed'), () =>
        backend.stashApply(path, index, pop),
      );
      outcome(path, result, t(pop ? 'repo.actions.stashPopped' : 'repo.actions.stashApplied'));
    });
  },

  stashDrop(path: string, index: number, message: string) {
    confirm({
      title: t('repo.actions.stashDropTitle'),
      message: t('repo.actions.stashDropMessage', { message }),
      confirm: t('repo.actions.delete'),
      danger: true,
      onConfirm: () =>
        exclusiveVoid(path, 'stash', () =>
          run(path, t('repo.actions.deleteFailed'), () => backend.stashDrop(path, index)),
        ),
    });
  },

  deleteTag(path: string, name: string) {
    // Remote où « Push des tags » les envoie : celui de la branche suivie, sinon origin,
    // sinon le seul remote. Plusieurs sans origin : pas de case (lequel choisir ?).
    const remotes = (infoOf(path)?.remotes ?? []).map((r) => r.name);
    const tracked = infoOf(path)?.head.upstream?.split('/')[0];
    const remote =
      remotes.find((r) => r === tracked) ??
      remotes.find((r) => r === 'origin') ??
      (remotes.length === 1 ? remotes[0] : undefined);
    confirm({
      title: t('repo.actions.deleteTagTitle', { name }),
      message: t('repo.actions.deleteTagMessage'),
      confirm: t('repo.actions.delete'),
      danger: true,
      // Case décochée : le tag reste sur le serveur sauf demande explicite.
      option: remote && t('repo.actions.deleteRemoteTag', { remote }),
      onConfirm: async (onServer) => {
        const deleted = await run(path, t('repo.actions.deleteFailed'), async () => {
          await backend.deleteTag(path, name);
          return true;
        });
        if (!deleted || !remote || !onServer) return;
        await withProgress(
          t('repo.actions.deletingRemoteTag', { name, remote }),
          (found) =>
            found
              ? t('repo.actions.remoteTagDeleted', { name, remote })
              : t('repo.actions.remoteTagAbsent', { name, remote }),
          () => backend.deleteRemoteTag(path, remote, name, repoAccount(path, remote)),
          { path, failedTitle: t('repo.actions.deleteRemoteTagFailed') },
        );
      },
    });
  },

  stage: (path: string, files: string[]) =>
    run(path, t('repo.actions.stageFailed'), () => backend.stage(path, files), true),
  unstage: (path: string, files: string[]) =>
    run(path, t('repo.actions.unstageFailed'), () => backend.unstage(path, files), true),

  discard(path: string, files: string[]) {
    confirm({
      title:
        files.length > 1
          ? t('repo.actions.discardMany', { count: files.length })
          : t('repo.actions.discardOne', { file: files[0] }),
      message: t('repo.actions.discardMessage'),
      confirm: t('repo.actions.discardConfirm'),
      danger: true,
      onConfirm: () =>
        exclusiveVoid(path, 'discard', () =>
          run(path, t('repo.actions.discardFailed'), () => backend.discard(path, files), true),
        ),
    });
  },

  /**
   * Commit des fichiers indexés. Un hook qui refuse (`pre-commit`, `commit-msg`) montre sa
   * sortie et propose de continuer sans hooks (`--no-verify`) ; `then` est alors appelé
   * après ce second commit (« Commit et push » : le push suit).
   */
  async commit(
    path: string,
    message: string,
    amend: boolean,
    noVerify = false,
    then?: (id: string) => unknown,
  ): Promise<string | undefined> {
    let refused: EngineError | null = null;
    const id = await exclusive(path, 'commit', async () => {
      const id = await run(path, t('repo.actions.commitFailed'), () =>
        backend.commit(path, message, amend, noVerify).catch((error: unknown) => {
          if (!noVerify && isEngineError(error) && error.code === 'hookFailed') refused = error;
          throw error;
        }),
      );
      if (id)
        notify.success(
          t(amend ? 'repo.actions.amended' : 'repo.actions.committed'),
          message.split('\n')[0],
          { path },
        );
      return id;
    });
    const hookError = refused as EngineError | null;
    if (hookError)
      offerSkipHooks(hookError, async () => {
        const forced = await git.commit(path, message, amend, true);
        if (forced) await then?.(forced);
      });
    return id;
  },

  /**
   * Ajoute des règles d'exclusion (sans doublon) et retire éventuellement des éléments
   * suivis de l'index ; rien n'est commité.
   */
  async ignore(
    path: string,
    rules: string[],
    target: IgnoreTarget = 'gitignore',
    untrack: string[] = [],
  ) {
    const file = target === 'gitignore' ? '.gitignore' : '.git/info/exclude';
    const added = await run(
      path,
      t('gitignore.failed', { file }),
      async () => {
        const count = await backend.appendIgnore(path, target, rules);
        if (untrack.length) await backend.untrack(path, untrack);
        return count;
      },
      true,
    );
    if (added === undefined) return;
    if (added) notify.success(t('gitignore.added', { count: added, file }), undefined, { path });
    else notify.info(t('gitignore.alreadyThere', { file }), undefined, { path });
    if (untrack.length) notify.info(t('gitignore.untracked'), undefined, { path });
  },
};

/**
 * Assistant (agents de code locaux) : un nouveau fil crée un worktree et sa branche, la
 * suppression d'un fil peut les retirer ; le dépôt est relu ensuite.
 */
export const assistantActions = {
  /** Nouveau fil, première demande envoyée ; le fil s'affiche. */
  async start(
    path: string,
    agent: AgentKind,
    prompt: string,
    skills: SkillRef[],
    isolate: boolean,
  ): Promise<AssistantThread | undefined> {
    // Mode d'autorisation du dernier choix (sélecteur du panneau).
    const mode = useAssistant.getState().permissionMode;
    const thread = await attempt(
      t('assistant.startFailed'),
      () => backend.assistantStart(path, agent, prompt, skills, isolate, mode),
      { path },
    );
    if (!thread) return undefined;
    const store = useAssistant.getState();
    store.upsert(path, thread);
    void store.select(path, thread.id);
    if (thread.worktree) {
      await useWorktrees.getState().load(path);
      await refresh(path);
    }
    return thread;
  },

  /** Demande suivante sur un fil. */
  async send(path: string, threadId: string, prompt: string, skills: SkillRef[]) {
    const thread = await attempt(
      t('assistant.sendFailed'),
      () => backend.assistantSend(path, threadId, prompt, skills),
      { path },
    );
    if (thread) useAssistant.getState().upsert(path, thread);
    return !!thread;
  },

  /**
   * Mode d'autorisation : retenu pour les nouveaux fils et, sur un fil (`threadId`),
   * appliqué aussitôt (ses demandes en attente qu'il couvre reçoivent leur réponse).
   */
  async setPermissionMode(path: string, threadId: string | null, mode: AssistantPermissionMode) {
    useAssistant.getState().setPermissionMode(mode);
    if (!threadId) return;
    const thread = await attempt(
      t('assistant.permissionMode.failed'),
      () => backend.assistantPermissionMode(path, threadId, mode),
      { path },
    );
    if (thread) useAssistant.getState().upsert(path, thread);
  },

  /** Réponse à une demande d'autorisation de l'agent. */
  answer(path: string, threadId: string, requestId: string, optionId: string) {
    return attempt(
      t('assistant.answerFailed'),
      () => backend.assistantPermission(path, threadId, requestId, optionId),
      { path },
    );
  },

  /**
   * Voir le travail de l'agent : le worktree dans un onglet, sur ses modifications en cours ;
   * sinon (tout est commité) la comparaison de sa branche avec son départ, dans le dépôt.
   */
  async review(path: string, thread: AssistantThread, work: AssistantWork) {
    if (!thread.worktree) return;
    if (work.changes > 0 || !thread.base || !thread.branch) {
      await openRepoChanges(thread.worktree);
      return;
    }
    useRepos
      .getState()
      .setView(path, { kind: 'compare', from: thread.base, to: thread.branch, mode: 'direct' });
  },

  /**
   * Commit du travail : rien n'est commité à la place de l'utilisateur. Le worktree s'ouvre sur
   * ses modifications, message prérempli du titre du fil (à relire, ou à faire écrire par l'IA).
   */
  async commit(thread: AssistantThread) {
    if (!thread.worktree) return;
    useCommitPrefill.getState().set(thread.worktree, thread.title);
    const root = await openRepoChanges(thread.worktree);
    // Racine lue par le moteur (séparateurs de Windows) : le message suit l'onglet.
    if (root && root !== thread.worktree) {
      useCommitPrefill.getState().take(thread.worktree);
      useCommitPrefill.getState().set(root, thread.title);
    }
  },

  /** Pull request de la branche du fil (poussée d'abord), sur le remote principal du dépôt. */
  async pullRequest(path: string, thread: AssistantThread) {
    const remote = mainRemote(infoOf(path)?.remotes ?? []);
    if (!thread.branch || !remote?.hosted) return;
    await git.createPullRequest(path, thread.branch, remote.name);
  },

  /**
   * Abandonne le travail d'un fil après confirmation : fil, historique, worktree et branche
   * supprimés, même si l'agent y a commité.
   */
  discard(path: string, thread: AssistantThread) {
    confirm({
      title: t('assistant.discardTitle'),
      message: t('assistant.discardMessage', { branch: thread.branch ?? '' }),
      confirm: t('assistant.discard'),
      danger: true,
      onConfirm: async () => {
        const done = await attempt(
          t('assistant.removeFailed'),
          () => backend.assistantDelete(path, thread.id, true, true).then(() => true),
          { path },
        );
        if (!done) return;
        useAssistant.getState().drop(path, thread.id);
        closeTabsOf(thread.worktree);
        await useWorktrees.getState().load(path);
        await refresh(path);
      },
    });
  },

  /**
   * Supprime un fil après confirmation ; son worktree (et sa branche, si l'agent n'y a rien
   * commité) aussi si la case est cochée.
   */
  remove(path: string, thread: AssistantThread) {
    confirm({
      title: t('assistant.removeTitle'),
      message: t('assistant.removeMessage', { title: thread.title }),
      confirm: t('common.delete'),
      danger: true,
      option: thread.worktree ? t('assistant.removeWorktree') : undefined,
      onConfirm: async (withWorktree) => {
        const removeWorktree = !!thread.worktree && withWorktree;
        const done = await attempt(
          t('assistant.removeFailed'),
          () => backend.assistantDelete(path, thread.id, removeWorktree, false).then(() => true),
          { path },
        );
        if (!done) return;
        useAssistant.getState().drop(path, thread.id);
        if (removeWorktree) {
          closeTabsOf(thread.worktree);
          await useWorktrees.getState().load(path);
          await refresh(path);
        }
      },
    });
  },
};

/** Ferme les onglets d'un worktree retiré (son dossier n'existe plus). */
function closeTabsOf(path: string | null) {
  if (!path) return;
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const tabs = useTabs.getState();
  for (const tab of tabs.tabs.filter((tab) => norm(tab.path) === norm(path))) tabs.close(tab.id);
}
