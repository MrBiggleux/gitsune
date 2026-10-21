import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Panneaux redimensionnables et leurs tailles, en px (bornes : `PANELS`). */
export const PANELS = {
  sidebar: { initial: 250, min: 180, max: 10_000 },
  // Pas de vraie limite : la vue du dépôt borne le panneau à la place disponible.
  details: { initial: 380, min: 240, max: 10_000 },
  // Modifications en cours : hauteur de la liste « Unstaged » (le reste pour « Staged »).
  wipUnstaged: { initial: 300, min: 80, max: 10_000 },
  conflictFiles: { initial: 230, min: 150, max: 480 },
  resolverResult: { initial: 260, min: 120, max: 900 },
} as const;

export type Panel = keyof typeof PANELS;

interface LayoutState {
  sizes: Record<Panel, number>;
  resize: (panel: Panel, size: number) => void;
  reset: (panel: Panel) => void;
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
      }),
    },
  ),
);
