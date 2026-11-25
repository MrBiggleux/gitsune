import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Panneaux redimensionnables et leurs tailles, en px (bornes : `PANELS`). */
export const PANELS = {
  sidebar: { initial: 250, min: 180, max: 10_000 },
  // Pas de vraie limite : la vue du dépôt borne le panneau à la place disponible.
  details: { initial: 380, min: 240, max: 10_000 },
  // Assistant (agents de code), tout à droite.
  assistant: { initial: 440, min: 320, max: 10_000 },
  // Modifications en cours : hauteur de la liste « Unstaged » (le reste pour « Staged »).
  wipUnstaged: { initial: 300, min: 80, max: 10_000 },
  // Détails en bas : hauteur du panneau (le graphe garde le reste, au moins `CENTER_MIN_HEIGHT`
  // de la vue du dépôt), largeur de sa colonne des fichiers et de la zone de commit.
  detailsBottom: { initial: 340, min: 180, max: 10_000 },
  bottomFiles: { initial: 380, min: 240, max: 10_000 },
  bottomCommit: { initial: 360, min: 260, max: 10_000 },
  // Détails d'un commit en bas : hauteur du haut (message, auteurs), plus basse qu'à droite
  // pour laisser la place aux fichiers.
  detailsHeadBelow: { initial: 170, min: 48, max: 10_000 },
  // Détails d'un commit : hauteur du haut (message, auteurs, issues), fixe d'un commit à
  // l'autre, au-delà de laquelle il défile ; le reste pour les fichiers.
  detailsHead: { initial: 300, min: 48, max: 10_000 },
  // Zone de commit : hauteur de la description (séparateur au-dessus de la zone).
  wipMessage: { initial: 76, min: 40, max: 10_000 },
  conflictFiles: { initial: 230, min: 150, max: 480 },
  // Paramètres du dépôt › Assistants IA : largeur de la liste des fichiers.
  aiList: { initial: 250, min: 180, max: 10_000 },
  resolverResult: { initial: 260, min: 120, max: 900 },
  // Revue d'une PR : largeur de la liste des fichiers (le diff garde au moins 320 px).
  reviewFiles: { initial: 280, min: 160, max: 10_000 },
  // Comparaison de révisions : largeur de la liste des fichiers.
  compareFiles: { initial: 340, min: 220, max: 10_000 },
  // Onglets sur le côté : largeur du panneau.
  tabs: { initial: 240, min: 170, max: 480 },
  // Vue « Déploiements » : arbre des espaces et dépôts, et colonne du plan.
  depTree: { initial: 280, min: 200, max: 10_000 },
  depPlan: { initial: 300, min: 220, max: 10_000 },
  // Paramètres du dépôt › .gitignore et .gitattributes : hauteur de l'éditeur (le reste
  // pour la liste des éléments ignorés ou des règles).
  rulesEditor: { initial: 260, min: 90, max: 10_000 },
} as const;

export type Panel = keyof typeof PANELS;

/** Panneaux latéraux de la vue d'un dépôt, masquables. */
export type SidePanel = 'sidebar' | 'details' | 'assistant';

interface LayoutState {
  sizes: Record<Panel, number>;
  /** Panneaux latéraux masqués (la zone centrale prend la place). */
  hidden: Record<SidePanel, boolean>;
  /** Onglets sur le côté : panneau réduit à une colonne d'initiales. */
  tabsCompact: boolean;
  toggleTabsCompact: () => void;
  toggle: (panel: SidePanel) => void;
  resize: (panel: Panel, size: number) => void;
  reset: (panel: Panel) => void;
}

/** Largeur gardée au diff quand les colonnes du panneau des détails en bas s'élargissent. */
export const BELOW_DIFF_MIN = 320;

/**
 * Plus grande largeur d'une colonne du panneau des détails en bas (fichiers, zone de
 * commit) : le diff garde `BELOW_DIFF_MIN`, l'autre colonne éventuelle sa largeur `others`
 * (`undefined` : largeur du panneau pas encore connue).
 */
export const belowColumnMax = (panelWidth: number, others = 0) =>
  panelWidth > 0
    ? Math.max(PANELS.bottomFiles.min, panelWidth - BELOW_DIFF_MIN - others)
    : undefined;

/**
 * Largeurs affichées des colonnes du panneau des détails en bas (fichiers, zone de
 * commit) : celles choisies, réduites quand le diff n'aurait plus `BELOW_DIFF_MIN`, chacune
 * selon ce qu'elle a au-dessus de son minimum, jamais en dessous (la largeur choisie reste
 * mémorisée pour une fenêtre plus large). Largeur du panneau pas encore connue : inchangées.
 */
export function belowColumns(
  panelWidth: number,
  columns: { width: number; min: number }[],
): number[] {
  const chosen = columns.map((c) => c.width);
  if (panelWidth <= 0) return chosen;
  const excess = chosen.reduce((a, b) => a + b, 0) - (panelWidth - BELOW_DIFF_MIN);
  if (excess <= 0) return chosen;
  const slack = columns.map((c) => Math.max(0, c.width - c.min));
  const total = slack.reduce((a, b) => a + b, 0);
  const cut = Math.min(excess, total);
  return columns.map((c, i) =>
    total > 0 ? Math.floor(c.width - (cut * slack[i]) / total) : Math.min(c.width, c.min),
  );
}

export const clampSize = (panel: Panel, size: number) =>
  Math.round(Math.min(PANELS[panel].max, Math.max(PANELS[panel].min, size)));

const initial = Object.fromEntries(
  Object.entries(PANELS).map(([k, v]) => [k, v.initial]),
) as Record<Panel, number>;

export const useLayout = create<LayoutState>()(
  persist(
    (set) => ({
      sizes: initial,
      // L'assistant reste fermé tant qu'on ne l'a pas ouvert.
      hidden: { sidebar: false, details: false, assistant: true },
      tabsCompact: false,
      toggleTabsCompact: () => set((s) => ({ tabsCompact: !s.tabsCompact })),
      toggle: (panel) => set((s) => ({ hidden: { ...s.hidden, [panel]: !s.hidden[panel] } })),
      resize: (panel, size) =>
        set((s) => ({ sizes: { ...s.sizes, [panel]: clampSize(panel, size) } })),
      reset: (panel) => set((s) => ({ sizes: { ...s.sizes, [panel]: PANELS[panel].initial } })),
    }),
    {
      name: 'gitsune.layout',
      version: 1,
      // Panneaux ajoutés depuis l'enregistrement : taille initiale.
      merge: (saved, current) => ({
        ...current,
        sizes: { ...current.sizes, ...((saved as Partial<LayoutState>)?.sizes ?? {}) },
        hidden: { ...current.hidden, ...((saved as Partial<LayoutState>)?.hidden ?? {}) },
        tabsCompact: (saved as Partial<LayoutState>)?.tabsCompact ?? current.tabsCompact,
      }),
    },
  ),
);

/** Demande d'affichage / masquage d'un panneau (palette, raccourcis), traitée par la vue. */
export const TOGGLE_PANEL_EVENT = 'gitsune:toggle-panel';
/** Commande de panneau : afficher / masquer, ou aller aux modifications (staging, commit). */
export type PanelCommand = SidePanel | 'changes';
export const requestTogglePanel = (panel: PanelCommand) =>
  window.dispatchEvent(new CustomEvent<PanelCommand>(TOGGLE_PANEL_EVENT, { detail: panel }));
