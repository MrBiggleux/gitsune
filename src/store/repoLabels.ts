import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { TAB_GROUP_COLORS, type TabGroupColor } from './tabGroups';

/**
 * Étiquettes des dépôts (« Perso », « Travail », « Client X »…), à ne pas confondre avec
 * les tags Git : propres à Gitsune, gardées localement. Une étiquette a un nom et une
 * couleur de la palette des groupes d'onglets ; un dépôt (chemin) en porte plusieurs.
 */
export interface RepoLabel {
  id: string;
  name: string;
  color: TabGroupColor;
}

/** Chemin du dépôt → identifiants de ses étiquettes. */
export type LabelAssignments = Record<string, string[]>;

/* ── Fonctions pures (testées seules) ──────────────────────────────────────── */

/** Ajoute ou retire une étiquette d'un dépôt. */
export function toggleAssignment(
  assignments: LabelAssignments,
  path: string,
  id: string,
): LabelAssignments {
  const current = assignments[path] ?? [];
  const next = current.includes(id) ? current.filter((l) => l !== id) : [...current, id];
  const result = { ...assignments };
  if (next.length) result[path] = next;
  else delete result[path];
  return result;
}

/** Retire une étiquette de tous les dépôts (suppression de l'étiquette). */
export function withoutLabel(assignments: LabelAssignments, id: string): LabelAssignments {
  return Object.fromEntries(
    Object.entries(assignments)
      .map(([path, ids]) => [path, ids.filter((l) => l !== id)] as const)
      .filter(([, ids]) => ids.length > 0),
  );
}

/**
 * Chemin qu'une recherche d'espace de travail donnait avant la 0.3 : racine choisie +
 * chemin relatif, séparateur du système (au lieu du chemin réel donné à l'ouverture).
 */
export function legacyScanPath(root: string, relative: string): string {
  if (!relative) return root;
  const sep = root.includes('\\') ? '\\' : '/';
  return `${root.replace(/[\\/]+$/, '')}${sep}${relative.split('/').join(sep)}`;
}

/**
 * Étiquettes posées sous un ancien chemin rattachées au chemin réel (fusionnées s'il en a
 * déjà) ; `null` si rien ne change.
 */
export function moveAssignments(
  assignments: LabelAssignments,
  moves: [from: string, to: string][],
): LabelAssignments | null {
  let result: LabelAssignments | null = null;
  for (const [from, to] of moves) {
    const ids = (result ?? assignments)[from];
    if (from === to || !ids?.length) continue;
    result = { ...(result ?? assignments) };
    result[to] = [...new Set([...(result[to] ?? []), ...ids])];
    delete result[from];
  }
  return result;
}

/** Étiquettes d'un dépôt, dans l'ordre des étiquettes. */
export const labelsOf = (labels: RepoLabel[], assignments: LabelAssignments, path: string) => {
  const ids = assignments[path];
  return ids?.length ? labels.filter((l) => ids.includes(l.id)) : [];
};

/** Filtre par étiquettes : le dépôt en porte au moins une (OU) ; filtre vide : tout passe. */
export const matchesLabels = (assignments: LabelAssignments, path: string, filter: string[]) =>
  !filter.length || (assignments[path] ?? []).some((id) => filter.includes(id));

/**
 * Recherche avec étiquettes : les mots `#nom` désignent des étiquettes (début du nom, sans
 * tenir compte de la casse) ; les autres mots restent une recherche de texte.
 */
export function parseLabelQuery(query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return {
    labels: words.filter((w) => w.startsWith('#') && w.length > 1).map((w) => w.slice(1)),
    words: words.filter((w) => !w.startsWith('#')),
  };
}

/** Le dépôt porte une étiquette dont le nom commence par chacun des préfixes demandés. */
export const hasLabelPrefixes = (repoLabels: RepoLabel[], prefixes: string[]) =>
  prefixes.every((p) => repoLabels.some((l) => l.name.toLowerCase().startsWith(p)));

/** Couleur pour une nouvelle étiquette : la première pas encore utilisée. */
export const nextLabelColor = (labels: RepoLabel[]): TabGroupColor =>
  TAB_GROUP_COLORS.find((c) => c !== 'grey' && !labels.some((l) => l.color === c)) ??
  TAB_GROUP_COLORS[(labels.length % (TAB_GROUP_COLORS.length - 1)) + 1];

/* ── Store ─────────────────────────────────────────────────────────────────── */

interface RepoLabelsState {
  labels: RepoLabel[];
  assignments: LabelAssignments;
  /** Filtre de l'accueil (identifiants d'étiquettes ; non conservé entre deux sessions). */
  homeFilter: string[];
  /** Crée une étiquette (et l'ajoute à `assignTo`) ; renvoie son identifiant. */
  create: (name: string, color: TabGroupColor, assignTo?: string) => string;
  update: (id: string, patch: Partial<Omit<RepoLabel, 'id'>>) => void;
  remove: (id: string) => void;
  toggle: (path: string, id: string) => void;
  /** Rattache au chemin réel les étiquettes posées sous un ancien chemin (`[ancien, réel]`). */
  move: (moves: [from: string, to: string][]) => void;
  toggleHomeFilter: (id: string) => void;
  clearHomeFilter: () => void;
}

export const useRepoLabels = create<RepoLabelsState>()(
  persist(
    (set) => ({
      labels: [],
      assignments: {},
      homeFilter: [],
      create(name, color, assignTo) {
        const id = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        set((s) => ({
          labels: [...s.labels, { id, name: name.trim(), color }],
          assignments: assignTo ? toggleAssignment(s.assignments, assignTo, id) : s.assignments,
        }));
        return id;
      },
      update: (id, patch) =>
        set((s) => ({
          labels: s.labels.map((l) =>
            l.id === id ? { ...l, ...patch, name: (patch.name ?? l.name).trim() || l.name } : l,
          ),
        })),
      remove: (id) =>
        set((s) => ({
          labels: s.labels.filter((l) => l.id !== id),
          assignments: withoutLabel(s.assignments, id),
          homeFilter: s.homeFilter.filter((f) => f !== id),
        })),
      toggle: (path, id) =>
        set((s) => ({ assignments: toggleAssignment(s.assignments, path, id) })),
      move: (moves) =>
        set((s) => {
          const assignments = moveAssignments(s.assignments, moves);
          return assignments ? { assignments } : s;
        }),
      toggleHomeFilter: (id) =>
        set((s) => ({
          homeFilter: s.homeFilter.includes(id)
            ? s.homeFilter.filter((f) => f !== id)
            : [...s.homeFilter, id],
        })),
      clearHomeFilter: () => set({ homeFilter: [] }),
    }),
    {
      name: 'gitsune.labels',
      version: 1,
      partialize: ({ labels, assignments }) => ({ labels, assignments }),
    },
  ),
);

/**
 * Étiquettes d'un dépôt pour l'affichage. Astuce React : le sélecteur renvoie une chaîne
 * (identifiants joints) pour ne redessiner que si les étiquettes de CE dépôt changent ;
 * la liste est ensuite reconstruite à partir des définitions.
 */
export function useLabelsOf(path: string): RepoLabel[] {
  const ids = useRepoLabels((s) => (s.assignments[path] ?? []).join(','));
  const labels = useRepoLabels((s) => s.labels);
  return ids ? labels.filter((l) => ids.split(',').includes(l.id)) : [];
}
