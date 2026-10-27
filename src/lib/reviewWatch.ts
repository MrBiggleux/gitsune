import type { MyPullRequests, OrgPullRequest } from './types';

/** Clé stable d'une relecture demandée : compte, dépôt et numéro. */
export const reviewKey = (accountId: string, pr: OrgPullRequest) =>
  `${accountId}|${pr.repo}#${pr.number}`;

/** Relectures demandées, tous comptes confondus. */
export function pendingReviews(prs: MyPullRequests[] | null) {
  return (prs ?? []).flatMap((p) =>
    p.reviewRequested.map((pr) => ({ accountId: p.accountId, pr })),
  );
}

/**
 * Relectures apparues depuis la dernière lecture (`seen`) ; un compte en échec n'est pas
 * comparé (ses relectures ne disparaissent pas de `seen`). Renvoie les nouvelles et la
 * liste à mémoriser.
 */
export function diffReviews(prs: MyPullRequests[], seen: string[]) {
  const failed = new Set(prs.filter((p) => p.error).map((p) => p.accountId));
  const current = pendingReviews(prs);
  const known = new Set(seen);
  const fresh = current.filter(({ accountId, pr }) => !known.has(reviewKey(accountId, pr)));
  const kept = seen.filter((key) => failed.has(key.split('|')[0]));
  const next = [
    ...new Set([...kept, ...current.map(({ accountId, pr }) => reviewKey(accountId, pr))]),
  ];
  return { fresh, next };
}
