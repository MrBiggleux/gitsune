import { AnimatePresence, motion } from 'motion/react';
import { CircleAlert, Swords } from 'lucide-react';
import { git } from '../../lib/actions';
import type { RepoState } from '../../lib/types';
import { useRepo, useRepos } from '../../store/repos';

const LABELS: Record<Exclude<RepoState, 'clean'>, string> = {
  merge: 'Fusion en cours',
  rebase: 'Rebase en cours',
  'cherry-pick': 'Cherry-pick en cours',
  revert: 'Revert en cours',
  bisect: 'Bisect en cours',
  'apply-mailbox': 'Application de patchs en cours',
};

/**
 * Bandeau des opérations en cours (fusion, rebase…) : état des conflits et actions
 * Résoudre / Continuer / Passer / Annuler.
 */
export function OperationBanner({ path }: { path: string }) {
  const repo = useRepo(path);
  const info = repo?.info;
  const state = info?.state ?? 'clean';
  const conflicts = info?.conflicts ?? 0;

  return (
    <AnimatePresence initial={false}>
      {info && state !== 'clean' && (
        <motion.div
          className={`op-banner${conflicts ? ' conflicts' : ''}`}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
        >
          <div className="op-banner-inner">
            {conflicts ? <Swords size={16} /> : <CircleAlert size={16} />}
            <strong>{LABELS[state]}</strong>
            <span className="muted">
              {conflicts
                ? `${conflicts} fichier${conflicts > 1 ? 's' : ''} en conflit à résoudre`
                : 'Tous les conflits sont résolus : vous pouvez continuer.'}
            </span>
            <span className="grow" />
            {conflicts > 0 && repo.view.kind !== 'conflicts' && (
              <button
                type="button"
                className="btn small primary"
                onClick={() => useRepos.getState().setView(path, { kind: 'conflicts', file: null })}
              >
                Résoudre
              </button>
            )}
            {state === 'rebase' && (
              <button
                type="button"
                className="btn small"
                onClick={() => void git.skipRebaseStep(path)}
              >
                Passer ce commit
              </button>
            )}
            <button
              type="button"
              className={`btn small${conflicts ? '' : ' primary'}`}
              disabled={conflicts > 0}
              title={conflicts ? 'Résolvez d’abord les conflits' : undefined}
              onClick={() => void git.continueOperation(path, null)}
            >
              Continuer
            </button>
            <button
              type="button"
              className="btn small ghost danger-text"
              onClick={() => git.abortOperation(path)}
            >
              Annuler l’opération
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
