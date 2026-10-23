import { ChevronDown, TriangleAlert } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import type { RefInfo } from '../../lib/types';
import { useRepos } from '../../store/repos';
import { useUi } from '../../store/ui';
import { openMenuBelow } from '../Menu';

/** Bandeaux écartés (« Ignorer ») : dépôt, branche et branche suivie disparue. */
const useDismissed = create<{ keys: Record<string, true>; dismiss: (key: string) => void }>()(
  persist(
    (set) => ({
      keys: {},
      dismiss: (key) => set((s) => ({ keys: { ...s.keys, [key]: true } })),
    }),
    { name: 'gitsune.upstream-gone', version: 1 },
  ),
);

/** Branches principales usuelles, par ordre de préférence (après celle de git flow). */
const MAIN_NAMES = ['develop', 'main', 'master', 'trunk'];

/**
 * Branche courante dont la branche suivie a été supprimée sur le serveur (souvent : sa pull
 * request a été fusionnée). On propose aussitôt de passer sur la branche principale et de
 * la mettre à jour, de changer de branche, ou de suivre une autre branche distante.
 */
export function UpstreamGoneBanner({ path }: { path: string }) {
  const t = useT();
  // Astuce React : `useShallow` compare champ par champ ; le bandeau ne se re-rend pas à
  // chaque rechargement des infos du dépôt, seulement quand ces trois valeurs changent.
  const head = useRepos(
    useShallow((s) => {
      const h = s.repos[path]?.info?.head;
      return { branch: h?.branch ?? null, upstream: h?.upstream ?? null, gone: !!h?.upstreamGone };
    }),
  );
  const refs = useRepos((s) => s.repos[path]?.refs);
  const develop = useRepos((s) => s.repos[path]?.flow?.develop);
  const key = `${path}|${head.branch}|${head.upstream}`;
  const dismissed = useDismissed((s) => !!s.keys[key]);

  // Branches principales disponibles (locales, sinon distantes : le checkout crée alors la
  // branche locale qui la suit), sans la branche courante.
  const mains = useMemo(() => {
    const names = [...new Set([develop, ...MAIN_NAMES].filter(Boolean) as string[])];
    const out: RefInfo[] = [];
    for (const name of names) {
      if (name === head.branch) continue;
      const ref =
        refs?.find((r) => r.kind === 'local' && r.shorthand === name) ??
        refs?.find((r) => r.kind === 'remote' && r.shorthand === `origin/${name}`) ??
        refs?.find((r) => r.kind === 'remote' && r.shorthand.endsWith(`/${name}`));
      if (ref) out.push(ref);
    }
    return out;
  }, [refs, develop, head.branch]);

  const show = head.gone && !!head.branch && !!head.upstream && !dismissed;
  const label = (ref: RefInfo) =>
    ref.kind === 'remote' ? ref.shorthand.slice(ref.shorthand.indexOf('/') + 1) : ref.shorthand;

  const switchAndUpdate = async (ref: RefInfo) => {
    const target = label(ref);
    const previous = head.branch;
    await git.checkoutRef(path, ref);
    // Checkout refusé (modifications en cours…) : l'erreur est déjà affichée, pas de pull.
    if (useRepos.getState().repos[path]?.info?.head.branch !== target) return;
    await git.pull(path);
    // Puis l'ancienne branche, devenue inutile si sa pull request a été fusionnée.
    if (previous) git.offerDeleteMerged(path, previous, target);
  };

  const locals = () =>
    (refs ?? [])
      .filter((r) => r.kind === 'local' && !r.isHead)
      .sort((a, b) => (b.time ?? 0) - (a.time ?? 0))
      .slice(0, 20);

  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.div
          className="op-banner gone-banner"
          role="alert"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
        >
          <div className="op-banner-inner">
            <TriangleAlert size={16} />
            <strong>{t('repo.upstreamGone.title', { upstream: head.upstream! })}</strong>
            <span className="muted">{t('repo.upstreamGone.hint', { branch: head.branch! })}</span>
            <span className="grow" />
            {mains.length > 0 && (
              <span className="btn-split">
                <button
                  type="button"
                  className="btn small primary"
                  onClick={() => void switchAndUpdate(mains[0])}
                >
                  {t('repo.upstreamGone.switchMain', { branch: label(mains[0]) })}
                </button>
                {mains.length > 1 && (
                  <button
                    type="button"
                    className="btn small primary btn-split-more"
                    aria-label={t('repo.upstreamGone.otherMains')}
                    title={t('repo.upstreamGone.otherMains')}
                    onClick={(e) =>
                      openMenuBelow(
                        e.currentTarget,
                        mains.slice(1).map((ref) => ({
                          label: t('repo.upstreamGone.switchMain', { branch: label(ref) }),
                          onClick: () => void switchAndUpdate(ref),
                        })),
                      )
                    }
                  >
                    <ChevronDown size={14} />
                  </button>
                )}
              </span>
            )}
            <button
              type="button"
              className="btn small"
              onClick={(e) =>
                openMenuBelow(e.currentTarget, [
                  `#${t('repo.upstreamGone.switchTo')}`,
                  ...locals().map((ref) => ({
                    label: ref.shorthand,
                    onClick: () => void git.checkoutRef(path, ref),
                  })),
                ])
              }
            >
              {t('repo.upstreamGone.switch')}
              <ChevronDown size={13} />
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() =>
                useUi.getState().open({
                  kind: 'tracking',
                  path,
                  branch: head.branch!,
                  upstream: head.upstream,
                })
              }
            >
              {t('repo.upstreamGone.track')}
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => useDismissed.getState().dismiss(key)}
            >
              {t('repo.upstreamGone.ignore')}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
