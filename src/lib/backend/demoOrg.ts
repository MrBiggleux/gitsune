import type {
  CheckState,
  OrgPullRequest,
  OrgPullRequests,
  OrgRepo,
  OrgRepos,
  ReviewState,
  Reviewer,
} from '../types';

/**
 * Organisation de démonstration (panneau des pull requests d'une organisation) : 1 300
 * dépôts, dont environ 120 pour l'équipe « paie », et des pull requests tirées d'une graine
 * par dépôt (toujours les mêmes d'un chargement à l'autre).
 */
export const DEMO_ORG = 'contoso';
export const DEMO_VIEWER = 's.fournier-contoso';
const VIEWER = DEMO_VIEWER;
const DAY = 86_400;

/** Générateur pseudo-aléatoire déterministe (mulberry32) d'après une graine texte. */
function rngOf(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEAMS: [string, number][] = [
  ['equipe-paie', 120],
  ['finance', 210],
  ['rh', 140],
  ['logistique', 180],
  ['data', 160],
  ['infra', 150],
  ['mobile', 90],
  ['site', 130],
  ['outils', 120],
];
const PARTS = ['api', 'web', 'batch', 'worker', 'lib', 'front', 'gateway', 'export', 'import'];

let repos: OrgRepo[] | null = null;

function orgRepos(): OrgRepo[] {
  if (repos) return repos;
  const rng = rngOf(DEMO_ORG);
  const now = Math.floor(Date.now() / 1000);
  const out: OrgRepo[] = [];
  for (const [team, count] of TEAMS) {
    for (let i = 0; i < count; i++) {
      const part = PARTS[i % PARTS.length];
      const name = i < PARTS.length ? `${team}-${part}` : `${team}-${part}-${Math.floor(i / 9)}`;
      // L'équipe « paie » est active : plus de dépôts avec des PR ouvertes.
      const active = rng() < (team === 'equipe-paie' ? 0.45 : 0.18);
      out.push({
        name,
        private: rng() < 0.8,
        openPrs: active ? 1 + Math.floor(rng() * 4) : 0,
        pushedAt: now - Math.floor(rng() * 60 * DAY),
      });
    }
  }
  repos = out.sort((a, b) => a.name.localeCompare(b.name));
  return repos;
}

export function demoOrgOwners(username: string): string[] {
  return username === VIEWER ? [DEMO_ORG, username] : [username];
}

export function demoOrgRepos(owner: string): OrgRepos | null {
  if (owner !== DEMO_ORG) return null;
  return { owner, viewer: VIEWER, repos: structuredClone(orgRepos()), truncated: false };
}

const TITLES = [
  'feat: export CSV des bulletins',
  'fix: arrondi des cotisations sur les temps partiels',
  'refactor: découpe du service de calcul',
  'chore(deps): bump serde from 1.0.210 to 1.0.215',
  'feat: filtre par établissement',
  'fix: fuseau horaire des échéances',
  'perf: cache des taux de cotisation',
  'docs: procédure de mise en production',
  'feat(api): pagination des déclarations',
  'test: cas limites des congés payés',
];
const AUTHORS = ['lea.martin', 'camille.r', 'julien-dupont', 'dependabot', VIEWER, 'nadia.benali'];
const BRANCHES = [
  'feature/export',
  'fix/arrondis',
  'refactor/calcul',
  'deps/serde',
  'feature/filtres',
];
const REVIEWS: ReviewState[] = ['review-required', 'approved', 'changes-requested', 'commented'];
const CHECKS: CheckState[] = ['success', 'success', 'pending', 'failure', 'none'];

export function demoOrgPullRequests(owner: string, names: string[]): OrgPullRequests {
  const byName = new Map(orgRepos().map((r) => [r.name, r]));
  const now = Math.floor(Date.now() / 1000);
  const items: OrgPullRequest[] = [];
  const failed: [string, string][] = [];
  for (const name of names) {
    const repo = owner === DEMO_ORG ? byName.get(name) : undefined;
    if (!repo) {
      failed.push([name, 'Could not resolve to a Repository']);
      continue;
    }
    const rng = rngOf(name);
    for (let i = 0; i < repo.openPrs; i++) {
      const number = 10 + Math.floor(rng() * 400);
      const author = AUTHORS[Math.floor(rng() * AUTHORS.length)];
      const review = REVIEWS[Math.floor(rng() * REVIEWS.length)];
      const reviewers: Reviewer[] = [];
      // Une PR sur trois attend la relecture de l'utilisateur.
      if (author !== VIEWER && rng() < 0.35)
        reviewers.push({ name: VIEWER, avatarUrl: null, state: 'review-required' });
      if (rng() < 0.6) reviewers.push({ name: 'lea.martin', avatarUrl: null, state: review });
      const updated = now - Math.floor(rng() * 12 * DAY);
      items.push({
        repo: name,
        id: `PR_${name}_${number}`,
        number,
        title: TITLES[Math.floor(rng() * TITLES.length)],
        author,
        authorAvatar: null,
        sourceBranch: BRANCHES[Math.floor(rng() * BRANCHES.length)],
        targetBranch: 'main',
        url: `https://github.com/${owner}/${name}/pull/${number}`,
        draft: rng() < 0.15,
        state: 'open',
        review: reviewers.some((r) => r.name === VIEWER) ? 'review-required' : review,
        reviewers,
        checks: CHECKS[Math.floor(rng() * CHECKS.length)],
        checkRuns: [],
        comments: Math.floor(rng() * 9),
        additions: Math.floor(rng() * 400),
        deletions: Math.floor(rng() * 150),
        createdAt: updated - Math.floor(rng() * 20 * DAY),
        updatedAt: updated,
      });
    }
  }
  items.sort((a, b) => b.updatedAt - a.updatedAt);
  return { items, failed };
}
