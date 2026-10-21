/**
 * Opérations Git déclenchées par l'interface : appel au moteur, notification du résultat,
 * puis rechargement du dépôt. Les composants n'appellent pas le moteur directement pour
 * les opérations qui modifient le dépôt.
 */
import { accountFor } from '../store/accounts';
import { useRepos } from '../store/repos';
import { useSettings } from '../store/settings';
import { attempt, notify, withProgress } from '../store/toasts';
import { confirm, useUi } from '../store/ui';
import { backend } from './backend';
import type { MergeOutcome, RebaseOutcome, RefInfo, ResetMode } from './types';

const refresh = (path: string) => useRepos.getState().refresh(path);
const repo = (path: string) => useRepos.getState().repos[path];

/** Compte du dépôt (d'après le remote `origin`, ou le premier). */
export function repoAccount(path: string) {
  const remotes = repo(path)?.info?.remotes ?? [];
  const remote = remotes.find((r) => r.name === 'origin') ?? remotes[0];
  return accountFor(path, remote?.hosted ?? null);
}

/** Après une fusion, un rebase… : message, et vue des conflits s'il y en a. */
function outcome(path: string, result: MergeOutcome | RebaseOutcome | undefined, what: string) {
  if (!result) return;
  if (result === 'conflicts') {
    notify.error(`${what} : conflits à résoudre`);
    useRepos.getState().setView(path, { kind: 'conflicts', file: null });
  } else if (result === 'up-to-date') notify.info('Déjà à jour');
  else notify.success(`${what} : terminé`);
}

async function run<T>(path: string, title: string, action: () => Promise<T>) {
  const result = await attempt(title, action);
  await refresh(path);
  return result;
}

export const git = {
  async fetch(path: string, quiet = false) {
    const options = { prune: true, accountId: repoAccount(path) };
    const result = quiet
      ? await backend.fetch(path, options, `auto-${Date.now()}`).then(
          () => true,
          () => undefined,
        )
      : await withProgress('Récupération', 'Remotes récupérés', async (opId) => {
          await backend.fetch(path, options, opId);
          return true;
        });
    if (result) useRepos.getState().patch(path, { lastFetch: Date.now() });
    await refresh(path);
  },

  async pull(path: string, rebase = useSettings.getState().pullRebase) {
    const result = await withProgress<MergeOutcome>(
      rebase ? 'Tirage (rebase)' : 'Tirage',
      (r) =>
        r === 'up-to-date'
          ? 'Déjà à jour'
          : r === 'conflicts'
            ? 'Tirage : conflits'
            : 'Branche à jour',
      (opId) => backend.pull(path, { rebase, accountId: repoAccount(path) }, opId),
    );
    if (result === 'conflicts')
      useRepos.getState().setView(path, { kind: 'conflicts', file: null });
    await refresh(path);
  },

  async push(path: string, force = false) {
    const head = repo(path)?.info?.head;
    if (!head?.branch) {
      notify.error('Impossible de pousser : HEAD est détachée');
      return;
    }
    const send = async (forced: boolean) => {
      await withProgress(
        forced ? `Poussée forcée de ${head.branch}` : `Poussée de ${head.branch}`,
        'Branche poussée',
        (opId) =>
          backend.push(path, { force: forced, tags: false, accountId: repoAccount(path) }, opId),
      );
      await refresh(path);
    };
    if (force || head.behind > 0) {
      confirm({
        title: 'Forcer la poussée ?',
        message: force
          ? `Remplacer ${head.upstream ?? 'la branche distante'} par ${head.branch} ? Les commits distants absents en local seront perdus (vérification de l’état connu, comme --force-with-lease).`
          : `${head.upstream} a ${head.behind} commit(s) absents en local. Tirez d’abord, ou forcez la poussée (vérification de l’état connu, comme --force-with-lease).`,
        confirm: 'Forcer',
        danger: true,
        onConfirm: () => send(true),
      });
      return;
    }
    await send(false);
  },

  async pushTags(path: string) {
    await withProgress('Poussée des tags', 'Tags poussés', (opId) =>
      backend.push(path, { force: false, tags: true, accountId: repoAccount(path) }, opId),
    );
    await refresh(path);
  },

  checkout: (path: string, ref: string) =>
    run(path, 'Extraction impossible', () => backend.checkout(path, ref)),

  checkoutCommit: (path: string, id: string) =>
    run(path, 'Extraction impossible', () => backend.checkoutCommit(path, id)),

  async checkoutRef(path: string, ref: RefInfo) {
    if (ref.kind === 'local' && ref.isHead) return;
    if (ref.kind === 'tag') return git.checkoutCommit(path, ref.target);
    await git.checkout(path, ref.shorthand);
  },

  createBranch: (path: string, name: string, from: string, checkout: boolean) =>
    run(path, 'Création de branche impossible', async () => {
      await backend.createBranch(path, name, from, checkout);
      notify.success(`Branche ${name} créée`);
    }),

  deleteBranch(path: string, ref: RefInfo) {
    if (ref.kind === 'remote') {
      const [remote, ...rest] = ref.shorthand.split('/');
      const branch = rest.join('/');
      confirm({
        title: 'Supprimer la branche distante ?',
        message: `La branche ${branch} sera supprimée sur ${remote}, pour tout le monde.`,
        confirm: 'Supprimer',
        danger: true,
        onConfirm: () =>
          run(path, 'Suppression impossible', async () => {
            await backend.deleteRemoteBranch(path, remote, branch, repoAccount(path));
            notify.success(`${ref.shorthand} supprimée`);
          }).then(() => undefined),
      });
      return;
    }
    confirm({
      title: `Supprimer ${ref.shorthand} ?`,
      message:
        'La branche locale sera supprimée. Ses commits restent accessibles s’ils sont fusionnés ou poussés.',
      confirm: 'Supprimer',
      danger: true,
      option: 'Forcer (même si elle n’est pas fusionnée)',
      onConfirm: (force) =>
        run(path, 'Suppression impossible', async () => {
          await backend.deleteBranch(path, ref.shorthand, force);
          notify.success(`Branche ${ref.shorthand} supprimée`);
        }).then(() => undefined),
    });
  },

  async merge(path: string, ref: string, noFastForward = false) {
    const result = await run(path, 'Fusion impossible', () =>
      backend.merge(path, ref, { noFastForward }),
    );
    outcome(path, result, `Fusion de ${ref}`);
  },

  async rebase(path: string, onto: string) {
    const result = await run(path, 'Rebase impossible', () => backend.rebase(path, onto));
    outcome(path, result, `Rebase sur ${onto}`);
  },

  async cherryPick(path: string, id: string) {
    const result = await run(path, 'Cherry-pick impossible', () => backend.cherryPick(path, id));
    outcome(path, result, 'Cherry-pick');
  },

  async revert(path: string, id: string) {
    const result = await run(path, 'Revert impossible', () => backend.revert(path, id));
    outcome(path, result, 'Revert');
  },

  reset(path: string, id: string, mode: ResetMode) {
    const labels: Record<ResetMode, string> = {
      soft: 'Soft : les modifications restent indexées.',
      mixed: 'Mixed : les modifications restent dans la copie de travail, non indexées.',
      hard: 'Hard : toutes les modifications non commitées seront PERDUES.',
    };
    confirm({
      title: `Réinitialiser sur ${id.slice(0, 7)} (${mode}) ?`,
      message: labels[mode],
      confirm: 'Réinitialiser',
      danger: mode === 'hard',
      onConfirm: () =>
        run(path, 'Réinitialisation impossible', () => backend.reset(path, id, mode)).then(
          () => undefined,
        ),
    });
  },

  async continueOperation(path: string, message: string | null) {
    const result = await run(path, 'Impossible de continuer', () =>
      backend.continueOperation(path, message),
    );
    outcome(path, result, 'Opération');
  },

  abortOperation(path: string) {
    confirm({
      title: 'Annuler l’opération en cours ?',
      message:
        'Le dépôt revient à son état d’avant la fusion / le rebase. Les résolutions faites seront perdues.',
      confirm: 'Annuler l’opération',
      danger: true,
      onConfirm: () =>
        run(path, 'Annulation impossible', async () => {
          await backend.abortOperation(path);
          notify.info('Opération annulée');
          useRepos.getState().setView(path, { kind: 'graph' });
        }).then(() => undefined),
    });
  },

  async skipRebaseStep(path: string) {
    const result = await run(path, 'Impossible de passer ce commit', () =>
      backend.skipRebaseStep(path),
    );
    outcome(path, result, 'Rebase');
  },

  stash: (path: string) => useUi.getState().open({ kind: 'stash', path }),

  async stashApply(path: string, index: number, pop: boolean) {
    const result = await run(path, 'Application de la remise impossible', () =>
      backend.stashApply(path, index, pop),
    );
    outcome(path, result, pop ? 'Remise appliquée et supprimée' : 'Remise appliquée');
  },

  stashDrop(path: string, index: number, message: string) {
    confirm({
      title: 'Supprimer la remise ?',
      message: `« ${message} » sera définitivement supprimée.`,
      confirm: 'Supprimer',
      danger: true,
      onConfirm: () =>
        run(path, 'Suppression impossible', () => backend.stashDrop(path, index)).then(
          () => undefined,
        ),
    });
  },

  deleteTag(path: string, name: string) {
    confirm({
      title: `Supprimer le tag ${name} ?`,
      message: 'Le tag local sera supprimé (pas sur les remotes).',
      confirm: 'Supprimer',
      danger: true,
      onConfirm: () =>
        run(path, 'Suppression impossible', () => backend.deleteTag(path, name)).then(
          () => undefined,
        ),
    });
  },

  stage: (path: string, files: string[]) =>
    run(path, 'Indexation impossible', () => backend.stage(path, files)),
  unstage: (path: string, files: string[]) =>
    run(path, 'Désindexation impossible', () => backend.unstage(path, files)),

  discard(path: string, files: string[]) {
    confirm({
      title:
        files.length > 1 ? `Abandonner ${files.length} fichiers ?` : `Abandonner ${files[0]} ?`,
      message: 'Les modifications non commitées seront perdues (fichiers non suivis : supprimés).',
      confirm: 'Abandonner',
      danger: true,
      onConfirm: () =>
        run(path, 'Abandon impossible', () => backend.discard(path, files)).then(() => undefined),
    });
  },

  async commit(path: string, message: string, amend: boolean) {
    const id = await run(path, 'Commit impossible', () => backend.commit(path, message, amend));
    if (id)
      notify.success(amend ? 'Dernier commit modifié' : 'Commit créé', message.split('\n')[0]);
    return id;
  },
};
