import {
  CircleAlert,
  Copy,
  ExternalLink,
  Filter,
  GitFork,
  Lock,
  RefreshCw,
  Search,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { hueOf, relativeTime } from '../../lib/format';
import { openLink } from '../../lib/openLink';
import type { RemoteRepo } from '../../lib/types';
import { useAccounts } from '../../store/accounts';
import { errorText, notify } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { openMenu } from '../Menu';
import { Empty, Spinner } from '../ui';
import { AccountPicker } from './common';

/**
 * Dépôts des comptes de l'utilisateur, à choisir dans une liste : partagé par le clone et
 * l'ajout d'un remote. Le dialogue garde la sélection ; `useAccountRepos` garde le reste
 * (compte affiché, chargement, recherche, filtre du compte).
 */

/** Couleur stable d'un langage, parmi celles des branches du thème. */
const langColor = (language: string) => `var(--lane-${hueOf(language) % 10})`;

/** Dépôts d'un compte, gardés le temps de la session (rouvrir un dialogue est instantané). */
const repoCache = new Map<string, RemoteRepo[]>();

/** Ligne choisie (clic) ou action principale demandée (double-clic, menu). */
export type RepoPick = (repo: RemoteRepo, action: 'select' | 'confirm') => void;

/**
 * État du navigateur de dépôts. `active` : faux tant que la liste n'est pas affichée (onglet
 * URL), aucune requête n'est alors envoyée.
 */
export function useAccountRepos(active: boolean) {
  const { accounts, loaded, load } = useAccounts();
  const [accountId, setAccountId] = useState<string | null>(null);
  // Dépôts chargés par compte (`error` si le chargement a échoué) ; absent : en cours.
  const [loadedRepos, setLoadedRepos] = useState<
    Record<string, { repos: RemoteRepo[] | null; error: string | null }>
  >(() => Object.fromEntries([...repoCache].map(([id, repos]) => [id, { repos, error: null }])));
  // Incrémenté par « Recharger » : relance le chargement du compte courant.
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  // Premier compte par défaut.
  const effectiveAccount = accountId ?? accounts[0]?.id ?? null;
  // Filtre des noms de dépôts du compte (appliqué par le moteur), sauf « Tout afficher ».
  const accountFilter = accounts.find((a) => a.id === effectiveAccount)?.repoFilter ?? '';
  const unfiltered = showAll && !!accountFilter;
  const cacheKey = effectiveAccount ? `${effectiveAccount}${unfiltered ? '|all' : ''}` : null;
  const current = cacheKey ? loadedRepos[cacheKey] : undefined;
  const repos = current?.repos ?? null;

  // Astuce React : l'effet ne fait que lancer la requête ; l'état n'est modifié qu'à
  // l'arrivée de la réponse (« en cours » se déduit de l'absence de résultat).
  useEffect(() => {
    if (!effectiveAccount || !cacheKey || !active || current) return;
    let cancelled = false;
    backend.remoteRepos(effectiveAccount, unfiltered).then(
      (list) => {
        repoCache.set(cacheKey, list);
        if (!cancelled) {
          setLoadedRepos((r) => ({ ...r, [cacheKey]: { repos: list, error: null } }));
        }
      },
      (e) => {
        if (!cancelled) {
          setLoadedRepos((r) => ({
            ...r,
            [cacheKey]: { repos: null, error: errorText(e) },
          }));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [effectiveAccount, cacheKey, unfiltered, active, current, reload]);

  // Astuce React : `useDeferredValue` garde la saisie fluide pendant le filtrage d'une
  // longue liste (le filtrage se fait avec un temps de retard, en basse priorité).
  const deferredQuery = useDeferredValue(query);
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const list = (repos ?? []).slice().sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    if (!q) return list;
    return list.filter((r) =>
      [r.fullName, r.description ?? '', r.language ?? ''].some((text) =>
        text.toLowerCase().includes(q),
      ),
    );
  }, [repos, deferredQuery]);

  return {
    accounts,
    loaded,
    accountId: effectiveAccount,
    selectAccount: (id: string) => {
      setAccountId(id);
      setQuery('');
    },
    repos,
    filtered,
    error: current?.error ?? null,
    loading: !!effectiveAccount && !current,
    refetch: () => {
      if (!cacheKey) return;
      repoCache.delete(cacheKey);
      setLoadedRepos((r) => {
        const next = { ...r };
        delete next[cacheKey];
        return next;
      });
      setReload((n) => n + 1);
    },
    query,
    setQuery,
    accountFilter,
    unfiltered,
    toggleFilter: () => setShowAll((v) => !v),
  };
}

export type AccountRepos = ReturnType<typeof useAccountRepos>;

/** Compte dont on affiche les dépôts, et « Recharger la liste ». */
export function RepoAccountBar({
  browser,
  onChange,
}: {
  browser: AccountRepos;
  /** Après un changement de compte (la sélection du dialogue ne vaut plus). */
  onChange?: (id: string) => void;
}) {
  const t = useT();
  if (!browser.accounts.length) return null;
  return (
    <div className="clone-account">
      <AccountPicker
        accounts={browser.accounts}
        value={browser.accountId}
        onChange={(id) => {
          browser.selectAccount(id);
          onChange?.(id);
        }}
      />
      <button
        type="button"
        className="icon-btn"
        title={t('dialogs.clone.reload')}
        disabled={browser.loading || !browser.accountId}
        onClick={browser.refetch}
      >
        <RefreshCw size={15} className={browser.loading ? 'spinning' : ''} />
      </button>
    </div>
  );
}

/**
 * Recherche et liste des dépôts du compte, ou invitation à ajouter un compte. `onPick` doit
 * rester la même fonction d'un rendu à l'autre (les lignes sont en `memo`).
 */
export function RepoBrowser({
  browser,
  selected,
  onPick,
  confirmLabel,
  confirmIcon,
}: {
  browser: AccountRepos;
  selected: string | null;
  onPick: RepoPick;
  /** Action principale d'une ligne (double-clic, premier élément du menu). */
  confirmLabel: string;
  confirmIcon: LucideIcon;
}) {
  const t = useT();
  const { repos, filtered, error, loading, accountFilter, unfiltered } = browser;
  if (!browser.accounts.length) {
    return (
      <Empty icon={<UserPlus size={30} />} title={t('dialogs.clone.noAccount')}>
        <p>{t('dialogs.clone.noAccountBody')}</p>
        <button
          type="button"
          className="btn primary"
          onClick={() => useUi.getState().open({ kind: 'accounts' })}
        >
          <UserPlus size={15} />
          {t('dialogs.clone.addAccount')}
        </button>
      </Empty>
    );
  }
  return (
    <div className="clone-browser">
      <div className="search-box">
        <Search size={15} />
        <input
          autoFocus
          className="search-input"
          value={browser.query}
          onChange={(e) => browser.setQuery(e.target.value)}
          placeholder={t('dialogs.clone.search')}
          spellCheck={false}
        />
        {repos && (
          <span className="faint search-count">
            {filtered.length} / {repos.length}
          </span>
        )}
      </div>
      {accountFilter && (
        <div className="clone-account-filter faint">
          <Filter size={12} />
          <span className="ellipsis">
            {unfiltered
              ? t('dialogs.clone.filterOff')
              : t('dialogs.clone.filterOn', { filter: accountFilter })}
          </span>
          <button type="button" className="link-btn" onClick={browser.toggleFilter}>
            {unfiltered ? t('dialogs.clone.applyFilter') : t('dialogs.clone.showAll')}
          </button>
        </div>
      )}
      <div className="repo-list" role="listbox">
        {loading && !repos ? (
          <div className="list-placeholder">
            <Spinner size={18} /> {t('dialogs.clone.loading')}
          </div>
        ) : error ? (
          <div className="list-placeholder error-text">
            <CircleAlert size={16} /> {error}
          </div>
        ) : filtered.length === 0 ? (
          <div className="list-placeholder faint">{t('dialogs.clone.noMatch')}</div>
        ) : (
          <RepoList
            repos={filtered}
            selected={selected}
            onPick={onPick}
            confirmLabel={confirmLabel}
            confirmIcon={confirmIcon}
          />
        )}
      </div>
    </div>
  );
}

type RowAction = { onPick: RepoPick; confirmLabel: string; confirmIcon: LucideIcon };

/**
 * Dépôts du compte : liste virtualisée (un compte peut en avoir des milliers) ; seules les
 * lignes visibles existent, et une ligne ne se redessine que si elle change.
 */
function RepoList({
  repos,
  selected,
  ...action
}: { repos: RemoteRepo[]; selected: string | null } & RowAction) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: repos.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 52,
    getItemKey: (i) => repos[i].fullName,
    overscan: 10,
  });
  return (
    <div className="repo-list-scroll" ref={scrollRef}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((v) => {
          const repo = repos[v.index];
          return (
            <div
              key={v.key}
              data-index={v.index}
              ref={virtualizer.measureElement}
              className="repo-list-row"
              style={{ transform: `translateY(${v.start}px)` }}
            >
              <RepoRow
                repo={repo}
                selected={selected === repo.fullName}
                onPick={action.onPick}
                confirmLabel={action.confirmLabel}
                confirmIcon={action.confirmIcon}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Astuce React : `confirmIcon` est un composant (référence stable), pas un élément JSX
// recréé à chaque rendu : `memo` peut ainsi comparer les props et sauter la ligne.
const RepoRow = memo(function RepoRow({
  repo: r,
  selected,
  onPick,
  confirmLabel,
  confirmIcon: ConfirmIcon,
}: { repo: RemoteRepo; selected: boolean } & RowAction) {
  const t = useT();
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={`repo-item${selected ? ' selected' : ''}`}
      onClick={() => onPick(r, 'select')}
      onDoubleClick={() => onPick(r, 'confirm')}
      onContextMenu={(e) => {
        onPick(r, 'select');
        const copy = (text: string) => {
          void navigator.clipboard.writeText(text);
          notify.flash(t('dialogs.menus.copied'));
        };
        openMenu(e, [
          `#${r.fullName}`,
          {
            label: confirmLabel,
            icon: <ConfirmIcon size={15} />,
            onClick: () => onPick(r, 'confirm'),
          },
          {
            label: t('dialogs.menus.openWeb'),
            icon: <ExternalLink size={15} />,
            onClick: () => void openLink(r.webUrl),
          },
          '-',
          {
            label: t('dialogs.menus.copyHttps'),
            icon: <Copy size={15} />,
            onClick: () => copy(r.httpsUrl),
          },
          r.sshUrl && {
            label: t('dialogs.menus.copySsh'),
            icon: <Copy size={15} />,
            onClick: () => copy(r.sshUrl!),
          },
        ]);
      }}
    >
      <div className="repo-item-main">
        <div className="repo-item-name">
          <span className="faint">{r.owner}/</span>
          <strong>{r.name}</strong>
          {r.private && (
            <span className="badge" title={t('dialogs.clone.privateTitle')}>
              <Lock size={10} /> {t('dialogs.clone.private')}
            </span>
          )}
          {r.fork && (
            <span className="badge" title="Fork">
              <GitFork size={10} /> {t('dialogs.clone.fork')}
            </span>
          )}
        </div>
        {r.description && <div className="repo-item-desc ellipsis">{r.description}</div>}
      </div>
      <div className="repo-item-meta">
        {r.language && (
          <span className="lang">
            <span className="lang-dot" style={{ background: langColor(r.language) }} />
            {r.language}
          </span>
        )}
        {r.updatedAt && <span className="faint">{relativeTime(r.updatedAt)}</span>}
      </div>
    </button>
  );
});
