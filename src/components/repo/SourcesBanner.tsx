import { AnimatePresence, motion } from 'motion/react';
import { ChevronDown, GitBranchPlus, PackageOpen } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import {
  pendingUpdate,
  repoSourcesActions,
  updateBranchName,
  useRepoSources,
} from '../../store/repoSources';
import { openMenuBelow } from '../Menu';

/**
 * Mises à jour d'une source partagée pour des éléments déployés dans ce dépôt. Les fichiers
 * partagés (commités) ne sont jamais modifiés sans accord : Voir, Appliquer (éventuellement
 * sur une nouvelle branche), Plus tard, Ignorer cette version.
 */
export function SourcesBanner({ path }: { path: string }) {
  const t = useT();
  const info = useRepoSources((s) => s.infos[path]);
  const later = useRepoSources((s) => s.later[path]);
  const [busy, setBusy] = useState(false);
  // Astuce React : `useMemo` évite de recalculer la proposition à chaque rendu du dépôt.
  const update = useMemo(() => pendingUpdate(info), [info]);
  const shown = update && update.signature !== later ? update : null;
  const onlyConflicts = !!shown && shown.conflicts === shown.items.length;
  // « Voir » montre d'abord un élément à résoudre, sinon le premier mis à jour.
  const first = shown?.items.find((d) => d.status === 'modified') ?? shown?.items[0];

  useEffect(() => {
    void useRepoSources.getState().load(path);
  }, [path]);

  const apply = async (branch: boolean) => {
    if (!shown) return;
    setBusy(true);
    try {
      await repoSourcesActions.apply(path, shown, branch);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence initial={false}>
      {shown && (
        <motion.div
          className="op-banner sources-banner"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
        >
          <div className="op-banner-inner">
            <PackageOpen size={16} />
            <strong>
              {t('sources.repo.banner', {
                name: shown.sourceName,
                version: shown.label,
                items: t('sources.repo.items', { count: shown.items.length }),
              })}
            </strong>
            <span className="muted ellipsis" title={shown.items.map((d) => d.path).join('\n')}>
              {shown.conflicts > 0
                ? t('sources.repo.bannerConflicts', { count: shown.conflicts })
                : shown.items.map((d) => d.item).join(', ')}
            </span>
            <span className="grow" />
            {onlyConflicts ? (
              // Que des conflits : rien à appliquer d'office, on choisit dans la page IA.
              <button
                type="button"
                className="btn small primary"
                onClick={() => repoSourcesActions.show(path, first)}
              >
                {t('sources.repo.resolve')}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => repoSourcesActions.show(path, first)}
                >
                  {t('sources.repo.see')}
                </button>
                <span className="btn-split">
                  <button
                    type="button"
                    className="btn small primary"
                    disabled={busy}
                    onClick={() => void apply(false)}
                  >
                    {t('sources.repo.apply')}
                  </button>
                  <button
                    type="button"
                    className="btn small primary btn-split-more"
                    disabled={busy}
                    aria-label={t('sources.repo.applyOptions')}
                    title={t('sources.repo.applyOptions')}
                    onClick={(e) =>
                      openMenuBelow(e.currentTarget, [
                        {
                          label: t('sources.repo.applyOnBranch', {
                            branch: updateBranchName(shown.label),
                          }),
                          icon: <GitBranchPlus size={14} />,
                          onClick: () => void apply(true),
                        },
                      ])
                    }
                  >
                    <ChevronDown size={14} />
                  </button>
                </span>
              </>
            )}
            <button
              type="button"
              className="btn small"
              onClick={() => useRepoSources.getState().dismiss(path, shown.signature)}
            >
              {t('sources.repo.later')}
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => void repoSourcesActions.ignore(path, shown.sourceId)}
            >
              {t('sources.repo.ignore')}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
