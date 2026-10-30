import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { TabGroupColor } from './tabGroups';

/**
 * Icône choisie pour un dépôt (paramètres du dépôt › Apparence) : une icône du catalogue de
 * l'interface (`components/repoIconCatalog.ts`) et une couleur de la palette des groupes, ou
 * un SVG du dépôt. Montrée
 * dans les onglets, l'accueil et l'ouverture rapide ; gardée dans le registre des dépôts
 * (et recopiée dans le dépôt, pour un dépôt déplacé).
 */
export interface RepoIconChoice {
  name: string;
  color: TabGroupColor;
  /** SVG pris dans le dépôt : chemin relatif… */
  file?: string;
  /** … et sa copie en data URL (`lib/svgIcon.ts`), affichée dans une `<img>`. */
  data?: string;
}

interface RepoIconsState {
  /** Chemin du dépôt → icône. */
  icons: Record<string, RepoIconChoice>;
  set: (path: string, icon: RepoIconChoice | null) => void;
}

export const useRepoIcons = create<RepoIconsState>()(
  persist(
    (set) => ({
      icons: {},
      set: (path, icon) =>
        set((s) => {
          const icons = { ...s.icons };
          if (icon) icons[path] = icon;
          else delete icons[path];
          return { icons };
        }),
    }),
    { name: 'gitsune.repoIcons', version: 1 },
  ),
);

/** Icône d'un dépôt (sélecteur étroit : seul ce dépôt fait redessiner). */
export const useRepoIcon = (path: string) => useRepoIcons((s) => s.icons[path]);
