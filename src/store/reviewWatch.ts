import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { t } from '../i18n';
import { diffReviews } from '../lib/reviewWatch';
import { useAccounts } from './accounts';
import { useMyWork } from './myWork';
import { useSettings } from './settings';
import { notify } from './toasts';

/** Première vérification après le lancement, puis toutes les 10 minutes. */
const FIRST_CHECK = 30_000;
const INTERVAL = 10 * 60_000;
/** Hébergeurs dont on sait lire les relectures demandées (voir providers/my_prs.rs). */
const WATCHED = new Set(['github', 'gitlab', 'azure']);

interface ReviewSeenState {
  /** Relectures déjà signalées (`compte|dépôt#numéro`). */
  seen: string[];
  /** Une première lecture a eu lieu : les relectures d'avant ne sont pas « nouvelles ». */
  initialized: boolean;
}

/** Relectures déjà connues, gardées d'une session à l'autre. */
export const useReviewSeen = create<ReviewSeenState>()(
  persist((): ReviewSeenState => ({ seen: [], initialized: false }), {
    name: 'gitsune.reviewSeen',
    version: 1,
  }),
);

// Chaque nouvelle liste de PR (surveillance ou « Mon travail ») : les relectures apparues
// depuis la précédente sont signalées, une fois.
useMyWork.subscribe((state, previous) => {
  if (!state.prs || state.prs === previous.prs) return;
  const { seen, initialized } = useReviewSeen.getState();
  const { fresh, next } = diffReviews(state.prs, seen);
  useReviewSeen.setState({ seen: next, initialized: true });
  if (!initialized || !fresh.length) return;
  if (fresh.length === 1) {
    const { pr } = fresh[0];
    notify.info(t('home.reviews.newOne'), `${pr.repo} #${pr.number} — ${pr.title}`);
  } else {
    const names = fresh.slice(0, 5).map(({ pr }) => `${pr.repo} #${pr.number}`);
    if (fresh.length > 5) names.push('…');
    notify.info(t('home.reviews.newMany', { count: fresh.length }), names.join(', '));
  }
});

let started = false;

/**
 * Surveillance des relectures demandées : quelques requêtes par compte (recherche de
 * l'hébergeur), au lancement puis toutes les 10 minutes, si l'option est active et qu'un
 * compte GitHub, GitLab ou Azure DevOps a un jeton.
 */
export function startReviewWatch() {
  if (started) return;
  started = true;
  const run = () => {
    if (!useSettings.getState().reviewWatch) return;
    const watched = useAccounts
      .getState()
      .accounts.some((a) => a.hasToken && WATCHED.has(a.provider));
    if (watched) void useMyWork.getState().refreshPrs();
  };
  setTimeout(run, FIRST_CHECK);
  setInterval(run, INTERVAL);
}
