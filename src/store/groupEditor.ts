import { create } from 'zustand';

/**
 * Éditeur d'un groupe d'onglets (bulle sous son étiquette) : groupe ouvert et position.
 * À part de la barre d'onglets pour que les menus (accueil, onglets) puissent l'ouvrir.
 */
export const useGroupEditor = create<{ groupId: string | null; anchor: DOMRect | null }>()(() => ({
  groupId: null,
  anchor: null,
}));

/**
 * Ouvre l'éditeur d'un groupe (nom, couleur, actions), comme la bulle de Chromium. Sans
 * élément d'ancrage (groupe tout juste créé), on attend que son étiquette soit affichée.
 */
export function openGroupEditor(groupId: string, anchor?: Element) {
  if (anchor) {
    useGroupEditor.setState({ groupId, anchor: anchor.getBoundingClientRect() });
    return;
  }
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const chip = document.querySelector(`[data-group-chip="${CSS.escape(groupId)}"]`);
      if (chip) useGroupEditor.setState({ groupId, anchor: chip.getBoundingClientRect() });
    }),
  );
}

export const closeGroupEditor = () => useGroupEditor.setState({ groupId: null, anchor: null });
