import { CaseSensitive, ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useT } from '../../i18n';
import { MAX_MATCHES } from '../../lib/diffSearch';
import { formatShortcut } from '../../lib/shortcuts';
import type { DiffSearch } from '../../hooks/useDiffSearch';

/** Barre de recherche d'un diff : saisie, compteur, casse, précédent / suivant, fermer. */
export function DiffSearchBar<L>({ search }: { search: DiffSearch<L> }) {
  const t = useT();
  const inputRef = useRef<HTMLInputElement>(null);
  // Ctrl+F (ou la loupe) : focus et texte sélectionné, même si la barre est déjà ouverte.
  useEffect(() => {
    if (!search.focusKey) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [search.focusKey, search.open]);
  if (!search.open) return null;
  const { matches, index, query } = search;
  const count = !query
    ? ''
    : matches.length
      ? t('repo.diff.search.position', {
          current: index + 1,
          total: matches.length >= MAX_MATCHES ? `${MAX_MATCHES}+` : matches.length,
        })
      : t('repo.diff.search.none');
  return (
    <div className="diff-search" role="search">
      <Search size={14} className="faint" />
      <input
        ref={inputRef}
        className={query && !matches.length ? 'no-match' : undefined}
        value={query}
        placeholder={t('repo.diff.search.placeholder')}
        aria-label={t('repo.diff.search.placeholder')}
        spellCheck={false}
        onChange={(e) => search.setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) search.prev();
            else search.next();
          } else if (e.key === 'Escape') {
            // Échap ferme la recherche, pas la vue du diff.
            e.preventDefault();
            e.stopPropagation();
            search.close();
          }
        }}
      />
      <span className="diff-search-count" aria-live="polite">
        {count}
      </span>
      <button
        type="button"
        className={`icon-btn small${search.caseSensitive ? ' on' : ''}`}
        aria-pressed={search.caseSensitive}
        title={t('repo.diff.search.caseSensitive')}
        onClick={() => search.setCaseSensitive(!search.caseSensitive)}
      >
        <CaseSensitive size={15} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        disabled={!matches.length}
        title={`${t('repo.diff.search.prev')} (${formatShortcut({ shift: true, key: 'Enter' }, t)})`}
        onClick={search.prev}
      >
        <ChevronUp size={15} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        disabled={!matches.length}
        title={`${t('repo.diff.search.next')} (${formatShortcut({ key: 'Enter' }, t)})`}
        onClick={search.next}
      >
        <ChevronDown size={15} />
      </button>
      <button
        type="button"
        className="icon-btn small"
        title={t('repo.diff.search.close')}
        onClick={search.close}
      >
        <X size={15} />
      </button>
    </div>
  );
}
