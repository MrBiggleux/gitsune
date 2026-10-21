import type { Variants } from 'motion/react';

/** Jours couverts par les statistiques et la carte d'activité (12 semaines). */
export const ACTIVITY_DAYS = 84;

/** Apparition en cascade des blocs de la page (le conteneur orchestre, les enfants suivent). */
export const stagger: Variants = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.06, delayChildren: 0.03 } },
};

export const rise: Variants = {
  hidden: { opacity: 0, y: 10 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.32, ease: [0.2, 0.8, 0.2, 1] } },
};

/** Date locale au format AAAA-MM-JJ (clé des jours de `ActivityStats`). */
export function dayKey(date: Date) {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

/** Chemin abrégé : dossier personnel remplacé par « ~ ». */
export function shortenPath(path: string) {
  return path
    .replace(/^\/home\/[^/]+(?=\/|$)/, '~')
    .replace(/^\/Users\/[^/]+(?=\/|$)/, '~')
    .replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/i, '~');
}

/** Tronque au milieu (« ~/projets/…/gitsune ») pour garder le début et la fin lisibles. */
export function middleEllipsis(text: string, max = 46) {
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) * 0.4);
  const tail = max - 1 - head;
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`;
}
