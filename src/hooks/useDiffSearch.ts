import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { findMatches, marksByLine, type Mark, type Match } from '../lib/diffSearch';

/** Recherche d'une vue de diff : état, correspondances, navigation. */
export interface DiffSearch<L> {
  open: boolean;
  query: string;
  setQuery: (query: string) => void;
  caseSensitive: boolean;
  setCaseSensitive: (on: boolean) => void;
  matches: Match<L>[];
  /** Correspondance courante (indice dans `matches`). */
  index: number;
  next: () => void;
  prev: () => void;
  show: () => void;
  close: () => void;
  /** Change à chaque demande d'affichage : la barre prend alors le focus. */
  focusKey: number;
  /** Portions surlignées d'une ligne (même tableau d'un rendu à l'autre). */
  marks: Map<L, Mark[]>;
  /** Portion courante dans une ligne (indice dans ses portions), sinon `null`. */
  currentMarkOf: (line: L) => number | null;
}

/**
 * Recherche dans les lignes d'un diff virtualisé (Ctrl+F, F3 / Maj+F3) : `go` fait défiler
 * jusqu'à la correspondance courante. `textOf` doit être stable (fonction du module). Le
 * raccourci n'agit que si la vue est affichée (`viewRef`) et hors d'une fenêtre.
 */
export function useDiffSearch<L>(
  lines: readonly L[],
  textOf: (line: L) => string,
  go: (match: Match<L>) => void,
  viewRef: RefObject<HTMLElement | null>,
): DiffSearch<L> {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [focusKey, setFocusKey] = useState(0);
  // Astuce React : `useDeferredValue` laisse la saisie fluide ; le parcours des lignes suit
  // avec la valeur « en retard » quand React a le temps.
  const deferred = useDeferredValue(query);
  const matches = useMemo(
    () => (open ? findMatches(lines, textOf, deferred, caseSensitive) : []),
    [open, lines, textOf, deferred, caseSensitive],
  );
  const marks = useMemo(() => marksByLine(matches), [matches]);
  // Correspondance courante, valable pour cette liste-là (nouvelle recherche : la première).
  const [pos, setPos] = useState<{ matches: Match<L>[]; index: number }>({
    matches: [],
    index: 0,
  });
  const index = pos.matches === matches ? pos.index : 0;
  const current = matches[index] ?? null;

  // Astuce React : la ref garde la dernière fonction `go` sans relancer l'effet à chaque rendu.
  const goRef = useRef(go);
  useEffect(() => {
    goRef.current = go;
  });
  useEffect(() => {
    if (current) goRef.current(current);
  }, [current]);

  const step = useCallback(
    (delta: 1 | -1) =>
      setPos((p) => {
        if (!matches.length) return p;
        const from = p.matches === matches ? p.index : 0;
        return { matches, index: (from + delta + matches.length) % matches.length };
      }),
    [matches],
  );
  const show = useCallback(() => {
    setOpen(true);
    setFocusKey((k) => k + 1);
  }, []);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const view = viewRef.current;
      // Vue masquée (autre onglet) ou fenêtre ouverte par-dessus : pas pour nous.
      if (!view || view.offsetParent === null) return;
      if ((e.target as Element | null)?.closest?.('[role="dialog"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        // Remplace la recherche du navigateur, qui ne voit que les lignes affichées.
        e.preventDefault();
        show();
      } else if (e.key === 'F3') {
        // F3 : résultat suivant (Maj : précédent) ; ouvre la recherche si besoin.
        e.preventDefault();
        if (open) step(e.shiftKey ? -1 : 1);
        else show();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewRef, open, show, step]);

  const currentMarkOf = useCallback(
    (line: L) =>
      current && current.line === line
        ? (marks.get(line)?.findIndex((m) => m.start === current.start) ?? null)
        : null,
    [current, marks],
  );

  return {
    open,
    query,
    setQuery,
    caseSensitive,
    setCaseSensitive,
    matches,
    index,
    next: () => step(1),
    prev: () => step(-1),
    show,
    close,
    focusKey,
    marks,
    currentMarkOf,
  };
}
