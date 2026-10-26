import { create } from 'zustand';
import { accountOf } from '../lib/actions';
import { backend } from '../lib/backend';
import type { Issue, IssueTitle } from '../lib/types';
import { useIssues } from './issues';

/**
 * Titres et états des issues citées par les commits (colonne « Issues » du graphe, détail
 * d'un commit). Rempli d'abord avec ce qui est déjà chargé (issues ouvertes de la barre
 * d'outils, liste et détails de la vue Issues), puis, pour les numéros inconnus visibles à
 * l'écran, par une requête groupée à l'hébergeur. Les erreurs sont silencieuses : une
 * pastille sans titre reste simplement neutre.
 */
interface IssueTitlesState {
  /** Par dépôt : titre et état d'un numéro, `null` s'il n'existe pas chez l'hébergeur. */
  known: Record<string, Record<number, IssueTitle | null>>;
  /** Demande les numéros encore inconnus (regroupés, après un court délai). */
  request: (path: string, numbers: number[]) => void;
  forget: (path: string) => void;
}

/** Entrées gardées au plus par dépôt (au-delà, on repart de ce qui est chargé). */
const CAP = 2000;
/** Numéros par requête (limite du moteur). */
const BATCH = 50;
const DELAY = 250;

const titleOf = (issue: Issue): IssueTitle => ({
  number: issue.number,
  title: issue.title,
  state: issue.state,
  pullRequest: false,
  url: issue.url,
  workItemType: issue.workItemType ?? null,
});

const same = (a: IssueTitle | null | undefined, b: IssueTitle) =>
  !!a && a.title === b.title && a.state === b.state && a.url === b.url;

// Hors état (pas de rendu) : numéros en attente et déjà demandés, minuteries par dépôt.
const pending = new Map<string, Set<number>>();
const asked = new Map<string, Set<number>>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

type Known = IssueTitlesState['known'];

/**
 * Titres ajoutés au cache d'un dépôt, ou `null` si rien ne change. Les objets inchangés
 * sont gardés tels quels (astuce React : un sélecteur zustand étroit, `known[path][n]`,
 * ne re-rend alors que la pastille dont le titre a vraiment changé).
 */
function withTitles(
  known: Known,
  path: string,
  titles: IssueTitle[],
  missing: number[] = [],
): Known | null {
  let current = known[path] ?? {};
  let next: Record<number, IssueTitle | null> | null = null;
  if (Object.keys(current).length > CAP) {
    current = {};
    next = {};
    asked.delete(path);
  }
  for (const title of titles) {
    if (same(current[title.number], title)) continue;
    next ??= { ...current };
    next[title.number] = title;
  }
  for (const number of missing) {
    if (number in current) continue;
    next ??= { ...current };
    next[number] = null;
  }
  return next ? { ...known, [path]: next } : null;
}

export const useIssueTitles = create<IssueTitlesState>()((set, get) => {
  const merge = (path: string, titles: IssueTitle[], missing: number[] = []) => {
    const known = withTitles(get().known, path, titles, missing);
    if (known) set({ known });
  };

  const flush = async (path: string) => {
    timers.delete(path);
    const numbers = [...(pending.get(path) ?? [])];
    pending.delete(path);
    for (let i = 0; i < numbers.length; i += BATCH) {
      const batch = numbers.slice(i, i + BATCH);
      try {
        const titles = await backend.issueTitles(path, batch, await accountOf(path));
        const found = new Set(titles.map((t) => t.number));
        merge(
          path,
          titles,
          batch.filter((n) => !found.has(n)),
        );
      } catch {
        // Pas de compte, hors ligne, portée absente… : les pastilles restent neutres.
      }
    }
  };

  return {
    known: {},
    request(path, numbers) {
      const known = get().known[path] ?? {};
      const done = asked.get(path) ?? new Set<number>();
      asked.set(path, done);
      const queue = pending.get(path) ?? new Set<number>();
      for (const n of numbers) {
        if (n in known || done.has(n)) continue;
        done.add(n);
        queue.add(n);
      }
      if (!queue.size) return;
      pending.set(path, queue);
      if (!timers.has(path))
        timers.set(
          path,
          setTimeout(() => void flush(path), DELAY),
        );
    },
    forget(path) {
      asked.delete(path);
      pending.delete(path);
      set((s) => {
        const { [path]: _, ...rest } = s.known;
        return { known: rest };
      });
    },
  };
});

// Tout ce que la vue Issues charge (listes, détails, créations, modifications) alimente le
// cache : une issue affichée là a aussi son titre dans le graphe, sans requête de plus.
useIssues.subscribe((state, previous) => {
  for (const [path, data] of Object.entries(state.repos)) {
    const before = previous.repos[path];
    if (data === before) continue;
    const titles: IssueTitle[] = [];
    if (data.open && data.open !== before?.open) titles.push(...data.open.items.map(titleOf));
    if (data.list && data.list !== before?.list) titles.push(...data.list.items.map(titleOf));
    if (data.details !== before?.details)
      for (const detail of Object.values(data.details)) titles.push(titleOf(detail.issue));
    const known = titles.length && withTitles(useIssueTitles.getState().known, path, titles);
    if (known) useIssueTitles.setState({ known });
  }
});
