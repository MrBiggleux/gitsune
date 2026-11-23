import { motion } from 'motion/react';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useAnimations } from '../../hooks/useTheme';
import { backend } from '../../lib/backend';
import { countChanges, mergeSummaries, withChanges } from '../../lib/changeCounts';
import type { ActivityStats, RepoSummary } from '../../lib/types';
import { useOrgPulls } from '../../store/orgPulls';
import { sortRecent, useRecent } from '../../store/recent';
import { useSettings } from '../../store/settings';
import { ActivityCard } from './ActivityCard';
import { EmptyHome } from './EmptyHome';
import { HomeHeader, type Identity } from './HomeHeader';
import { LabelFilterBar } from '../RepoLabels';
import { RecentRepos } from './RecentRepos';
import { ACTIVITY_DAYS, rise, stagger } from './shared';
import { StatsCards } from './StatsCards';
import { Workspaces } from './Workspaces';
import { Deployments, MyWork, OrgPullRequests } from '../LazyViews';
import { useDeployments } from '../../store/deployments';
import { useMyWork } from '../../store/myWork';
import { Spinner } from '../ui';

/**
 * Accueil : salutation et actions rapides, statistiques personnelles, carte d'activité et
 * dépôts récents.
 */
export function Home() {
  const animations = useAnimations();
  const repos = useRecent((s) => s.repos);
  const recents = useMemo(() => sortRecent(repos), [repos]);
  // Astuce React : une clé texte stable évite de relancer les effets à chaque nouveau
  // tableau (même contenu, autre référence).
  const pathsKey = recents.map((r) => r.path).join('\n');
  const myEmails = useSettings((s) => s.myEmails);

  const [identity, setIdentity] = useState<Identity | null>(null);
  const [summaries, setSummaries] = useState<Record<string, RepoSummary>>({});
  const [activity, setActivity] = useState<ActivityStats | null>(null);
  // Incrémenté quand la fenêtre redevient visible : relance les chargements.
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    backend.globalIdentity().then(
      (id) => alive && setIdentity(id),
      () => alive && setIdentity({ name: null, email: null }),
    );
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    // Au plus un rechargement par minute : `focus` et `visibilitychange` arrivent souvent
    // ensemble, et passer d'une fenêtre à l'autre ne doit pas relire tous les dépôts.
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return;
      last = Date.now();
      setTick((t) => t + 1);
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  // Résumés des dépôts récents : d'abord légers (branche, avance/retard, dernier commit :
  // quelques millisecondes), affichés aussitôt ; puis les fichiers modifiés, dépôt par
  // dépôt (un statut complet chacun, parfois plusieurs secondes) : un gros dépôt ne retient
  // plus toutes les cartes.
  useEffect(() => {
    const paths = pathsKey ? pathsKey.split('\n') : [];
    if (!paths.length) return;
    let alive = true;
    backend.summaries(paths, false).then(
      (list) => {
        if (!alive) return;
        // Astuce React : la forme fonction de `setState` part de l'état le plus récent,
        // même quand plusieurs mises à jour arrivent avant le prochain rendu.
        setSummaries((known) => mergeSummaries(known, list));
        void countChanges(
          list.filter((s) => s.exists).map((s) => s.path),
          (path, changes) => setSummaries((known) => withChanges(known, path, changes)),
          { stopped: () => !alive },
        );
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [pathsKey, tick]);

  // Activité : les adresses choisies dans les réglages, sinon celle de la configuration Git.
  const emailsKey = (myEmails.length ? myEmails : identity?.email ? [identity.email] : []).join(
    '\n',
  );
  useEffect(() => {
    const paths = pathsKey ? pathsKey.split('\n') : [];
    if (!paths.length || identity === null) return;
    let alive = true;
    const emails = emailsKey ? emailsKey.split('\n') : [];
    backend.activity(paths, emails, ACTIVITY_DAYS).then(
      (stats) => alive && setActivity(stats),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [pathsKey, emailsKey, identity, tick]);

  const empty = recents.length === 0;
  // Pull requests de l'organisation : à la place de la vue d'ensemble.
  const orgPrs = useOrgPulls((s) => s.open);
  // « Mon travail » : de même, à la place de la vue d'ensemble.
  const myWork = useMyWork((s) => s.open);
  // Déploiements des sources partagées : de même, à la place de la vue d'ensemble.
  const deployments = useDeployments((s) => s.open);

  if (deployments) {
    return (
      <div className="home">
        <div className="home-inner home-org-prs home-deployments">
          <Suspense
            fallback={
              <div className="details-loading">
                <Spinner />
              </div>
            }
          >
            <Deployments />
          </Suspense>
        </div>
      </div>
    );
  }

  if (myWork) {
    return (
      <div className="home">
        <div className="home-inner home-org-prs">
          <Suspense
            fallback={
              <div className="details-loading">
                <Spinner />
              </div>
            }
          >
            <MyWork />
          </Suspense>
        </div>
      </div>
    );
  }

  if (orgPrs) {
    return (
      <div className="home">
        <div className="home-inner home-org-prs">
          <Suspense
            fallback={
              <div className="details-loading">
                <Spinner />
              </div>
            }
          >
            <OrgPullRequests />
          </Suspense>
        </div>
      </div>
    );
  }

  return (
    <div className="home">
      <motion.div
        className="home-inner"
        variants={stagger}
        initial={animations ? 'hidden' : false}
        animate="shown"
      >
        <HomeHeader identity={identity} compact={empty} />
        {empty ? (
          <>
            <EmptyHome />
            <motion.div className="home-workspaces" variants={rise}>
              <Workspaces />
            </motion.div>
          </>
        ) : (
          <div className="home-grid">
            <motion.div className="home-stats" variants={rise}>
              <StatsCards activity={activity} recentCount={recents.length} />
            </motion.div>
            <motion.div className="home-activity" variants={rise}>
              <ActivityCard activity={activity} />
            </motion.div>
            <motion.div className="home-recent" variants={rise}>
              <LabelFilterBar />
              <RecentRepos recents={recents} summaries={summaries} />
              <Workspaces />
            </motion.div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
