import { AnimatePresence, motion } from 'motion/react';
import { CircleAlert, Swords } from 'lucide-react';
import { useT, type MessageKey } from '../../i18n';
import { git } from '../../lib/actions';
import type { RepoState } from '../../lib/types';
import { useRepos } from '../../store/repos';

/** Clé du libellé de chaque opération en cours. */
const LABELS = {
  merge: 'repo.banner.merge',
  rebase: 'repo.banner.rebase',
  'cherry-pick': 'repo.banner.cherryPick',
  revert: 'repo.banner.revert',
  bisect: 'repo.banner.bisect',
  'apply-mailbox': 'repo.banner.applyMailbox',
} as const satisfies Record<Exclude<RepoState, 'clean'>, MessageKey>;

/**
 * Bandeau des opérations en cours (fusion, rebase…) : état des conflits et actions
 * Résoudre / Continuer / Passer / Annuler.
 */
export function OperationBanner({ path }: { path: string }) {
  const t = useT();
  const info = useRepos((s) => s.repos[path]?.info);
  const viewKind = useRepos((s) => s.repos[path]?.view.kind);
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
            <strong>{t(LABELS[state])}</strong>
            <span className="muted">
              {conflicts
                ? t('repo.banner.conflicts', { count: conflicts })
                : t('repo.banner.resolved')}
            </span>
            <span className="grow" />
            {conflicts > 0 && viewKind !== 'conflicts' && (
              <button
                type="button"
                className="btn small primary"
                onClick={() => useRepos.getState().setView(path, { kind: 'conflicts', file: null })}
              >
                {t('repo.banner.resolve')}
              </button>
            )}
            {state === 'rebase' && (
              <button
                type="button"
                className="btn small"
                onClick={() => void git.skipRebaseStep(path)}
              >
                {t('repo.banner.skip')}
              </button>
            )}
            <button
              type="button"
              className={`btn small${conflicts ? '' : ' primary'}`}
              disabled={conflicts > 0}
              title={conflicts ? t('repo.banner.resolveFirst') : undefined}
              onClick={() => void git.continueOperation(path, null)}
            >
              {t('repo.banner.continue')}
            </button>
            <button
              type="button"
              className="btn small ghost danger-text"
              onClick={() => git.abortOperation(path)}
            >
              {t('repo.banner.abort')}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
