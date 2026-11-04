import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowLeft, Filter, GitPullRequest, RefreshCw, Search, TriangleAlert } from 'lucide-react';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useT, type MessageKey } from '../../i18n';
import { describeError } from '../../i18n/errors';
import type { OrgPullRequest, ProviderKind } from '../../lib/types';
import { openLink } from '../../lib/openLink';
import { prHosted, reviewInGitsune } from '../../lib/reviewPr';
import { useAccounts } from '../../store/accounts';
import {
  AUTO_LOAD_LIMIT,
  awaitsMe,
  matchedRepos,
  orgKey,
  useOrgPulls,
  type OrgPrFilter,
  type OrgPrSort,
} from '../../store/orgPulls';
import { Select } from '../Select';
import { Empty, Segmented, Spinner, Switch } from '../ui';
import { ProviderMark } from '../dialogs/common';
import { OrgPrRow } from './OrgPrRow';

/** Hébergeurs du panneau. */
const ORG_PROVIDERS = new Set<ProviderKind>(['github', 'gitlab', 'azure']);

/** Ce que désigne le « propriétaire » selon l'hébergeur : organisation, groupe, projet. */
const OWNER_LABEL: Record<string, MessageKey> = {
  github: 'home.orgPrs.owner',
  gitlab: 'home.orgPrs.group',
  azure: 'home.orgPrs.project',
};

/** Délai avant de lire les dépôts ajoutés par le filtre (le temps de finir la saisie). */
const PATTERN_DELAY = 600;

/**
 * Pull requests ouvertes de toute une organisation GitHub, d'un groupe GitLab ou d'un projet
 * Azure DevOps (accueil) : dépôts filtrés par nom (`equipe-*`, `!*-legacy`…), puis toutes
 * leurs PR dans une liste virtualisée, avec les filtres « à relire par moi » et « les
 * miennes ». Seuls les dépôts qui ont des PR ouvertes sont interrogés, par lots.
 */
export function OrgPullRequests() {
  const t = useT();
  const accounts = useAccounts((s) => s.accounts);
  const usable = useMemo(
    () => accounts.filter((a) => ORG_PROVIDERS.has(a.provider) && a.hasToken),
    [accounts],
  );
  const accountId = useOrgPulls((s) => s.accountId);
  const owner = useOrgPulls((s) => s.owner);
  const owners = useOrgPulls((s) => (accountId ? s.owners[accountId] : undefined));
  const key = accountId && owner ? orgKey(accountId, owner) : null;
  const repos = useOrgPulls((s) => (key ? s.repos[key]?.data : undefined));
  const loaded = useOrgPulls((s) => (key ? s.loaded[key] : undefined));
  // Filtre des dépôts : celui du compte (aussi appliqué à la liste des dépôts du clone).
  const savedPattern = useAccounts(
    (s) => s.accounts.find((a) => a.id === accountId)?.repoFilter ?? '',
  );
  const filter = useOrgPulls((s) => s.filter);
  const sort = useOrgPulls((s) => s.sort);
  const hideDrafts = useOrgPulls((s) => s.hideDrafts);
  const busy = useOrgPulls((s) => s.busy);
  const error = useOrgPulls((s) => s.error);
  const { set, load, loadOwners } = useOrgPulls.getState();

  const account = usable.find((a) => a.id === accountId);
  const provider = account?.provider ?? 'github';
  // Clic sur une PR : relecture dans Gitsune (clone local, ou proposé), sinon le navigateur.
  const review = useCallback(
    (pr: OrgPullRequest) => {
      const hosted = account && prHosted(account, pr.repo, owner);
      if (hosted) void reviewInGitsune(hosted, pr.number, account.id);
      else void openLink(pr.url);
    },
    [account, owner],
  );
  // Compte choisi d'office : un compte GitHub d'organisation, sinon le premier. Pour
  // GitLab et Azure DevOps, le groupe ou le projet vient de la liste lue ensuite.
  useEffect(() => {
    if (accountId && usable.some((a) => a.id === accountId)) return;
    const first =
      usable.find((a) => a.provider === 'github' && a.organization) ??
      usable.find((a) => a.provider === 'github') ??
      usable[0];
    if (first)
      set({
        accountId: first.id,
        owner: first.provider === 'github' ? (first.organization ?? null) : null,
      });
  }, [accountId, usable, set]);
  useEffect(() => {
    if (accountId && !owners) void loadOwners(accountId);
  }, [accountId, owners, loadOwners]);
  useEffect(() => {
    if (key) void load();
  }, [key, load]);

  // Filtre des dépôts : saisi librement, appliqué tout de suite à la liste affichée,
  // enregistré dans le compte (et les nouveaux dépôts lus) une fois la saisie finie.
  const [pattern, setPattern] = useState(savedPattern);
  const [patternFor, setPatternFor] = useState({ accountId, savedPattern });
  if (patternFor.accountId !== accountId || patternFor.savedPattern !== savedPattern) {
    // Astuce React : état « dérivé » remis à jour pendant le rendu quand le compte (ou
    // son filtre, changé ailleurs) change, sans effet ni rendu intermédiaire faux.
    setPatternFor({ accountId, savedPattern });
    setPattern(savedPattern);
  }
  useEffect(() => {
    if (!accountId || pattern === savedPattern) return;
    const timer = setTimeout(() => {
      void useAccounts
        .getState()
        .setRepoFilter(accountId, pattern)
        .then(() => load());
    }, PATTERN_DELAY);
    return () => clearTimeout(timer);
  }, [accountId, pattern, savedPattern, load]);

  const deferredPattern = useDeferredValue(pattern);
  const { matched, withPrs } = useMemo(
    () => matchedRepos(repos, deferredPattern),
    [repos, deferredPattern],
  );
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());
  const viewer = repos?.viewer ?? '';

  const all = useMemo(() => {
    const out: OrgPullRequest[] = [];
    for (const name of withPrs) out.push(...(loaded?.byRepo[name] ?? []));
    return out;
  }, [withPrs, loaded]);
  const counts = useMemo(
    () => ({
      all: all.length,
      review: all.filter((pr) => awaitsMe(pr, viewer)).length,
      mine: all.filter((pr) => pr.author === viewer).length,
    }),
    [all, viewer],
  );
  const items = useMemo(() => {
    const kept = all.filter(
      (pr) =>
        (!hideDrafts || !pr.draft) &&
        (filter === 'all' || (filter === 'review' ? awaitsMe(pr, viewer) : pr.author === viewer)) &&
        (!deferredQuery ||
          pr.title.toLowerCase().includes(deferredQuery) ||
          pr.author.toLowerCase().includes(deferredQuery) ||
          pr.repo.toLowerCase().includes(deferredQuery) ||
          pr.sourceBranch.toLowerCase().includes(deferredQuery)),
    );
    return kept.sort((a, b) =>
      sort === 'repo'
        ? a.repo.localeCompare(b.repo) || b.updatedAt - a.updatedAt
        : sort === 'created'
          ? b.createdAt - a.createdAt
          : b.updatedAt - a.updatedAt,
    );
  }, [all, hideDrafts, filter, viewer, deferredQuery, sort]);
  const failed = useMemo(
    () => Object.entries(loaded?.failed ?? {}).filter(([name]) => withPrs.includes(name)),
    [loaded, withPrs],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 58,
    getItemKey: (i) => items[i].id,
    overscan: 12,
  });

  if (!usable.length) {
    return (
      <div className="org-prs">
        <OrgHeader />
        <Empty icon={<GitPullRequest size={36} />} title={t('home.orgPrs.noAccount')}>
          {t('home.orgPrs.noAccountBody')}
        </Empty>
      </div>
    );
  }

  return (
    <div className="org-prs">
      <OrgHeader />
      <div className="org-prs-bar">
        <Select
          value={accountId ?? ''}
          onChange={(id) => set({ accountId: id, owner: null })}
          options={usable.map((a) => ({
            value: a.id,
            label: `${a.label} (${a.username})`,
            icon: <ProviderMark provider={a.provider} size={14} />,
          }))}
          aria-label={t('home.orgPrs.account')}
        />
        <Select
          value={owner ?? ''}
          onChange={(o) => set({ owner: o })}
          options={(owners ?? (owner ? [owner] : [])).map((o) => ({ value: o, label: o }))}
          placeholder={busy === 'owners' ? t('home.orgPrs.loadingOwners') : '—'}
          aria-label={t(OWNER_LABEL[provider])}
          title={t(OWNER_LABEL[provider])}
        />
        <label className="org-prs-pattern" title={t('home.orgPrs.patternHint')}>
          <Filter size={14} className="faint" />
          <input
            className="mono"
            value={pattern}
            placeholder={t('home.orgPrs.patternPlaceholder')}
            aria-label={t('home.orgPrs.pattern')}
            spellCheck={false}
            onChange={(e) => setPattern(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="btn small"
          disabled={!key || !!busy}
          onClick={() => void load(true)}
          title={t('home.orgPrs.refreshHint')}
        >
          {busy === 'repos' || busy === 'prs' ? <Spinner size={12} /> : <RefreshCw size={14} />}{' '}
          {t('home.orgPrs.refresh')}
        </button>
      </div>
      {repos && (
        <p className="faint org-prs-summary">
          {t('home.orgPrs.summary', {
            matched: matched.length,
            total: repos.repos.length,
            withPrs: withPrs.length,
            prs: all.length,
          })}
          {busy === 'repos' && ` · ${t('home.orgPrs.loadingRepos')}`}
          {busy === 'prs' && ` · ${t('home.orgPrs.loadingPrs')}`}
        </p>
      )}
      <div className="org-prs-filters">
        <Segmented<OrgPrFilter>
          value={filter}
          onChange={(f) => set({ filter: f })}
          options={[
            { value: 'all', label: `${t('home.orgPrs.filter.all')} ${counts.all}` },
            { value: 'review', label: `${t('home.orgPrs.filter.review')} ${counts.review}` },
            { value: 'mine', label: `${t('home.orgPrs.filter.mine')} ${counts.mine}` },
          ]}
        />
        <label className="row-gap org-prs-drafts">
          <Switch
            on={hideDrafts}
            onChange={(on) => set({ hideDrafts: on })}
            label={t('home.orgPrs.hideDrafts')}
          />
          <span>{t('home.orgPrs.hideDrafts')}</span>
        </label>
        <span className="grow" />
        <label className="org-prs-search">
          <Search size={13} className="faint" />
          <input
            value={query}
            placeholder={t('home.orgPrs.search')}
            aria-label={t('home.orgPrs.search')}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <Select<OrgPrSort>
          value={sort}
          onChange={(s) => set({ sort: s })}
          options={(['updated', 'created', 'repo'] as const).map((value) => ({
            value,
            label: t(`home.orgPrs.sort.${value}`),
          }))}
          aria-label={t('home.orgPrs.sortLabel')}
        />
      </div>
      {error && (
        <div className="source-error">
          <TriangleAlert size={14} /> <span>{describeError(error, t)}</span>
        </div>
      )}
      {failed.length > 0 && (
        <p
          className="faint org-prs-failed"
          title={failed.map(([n, e]) => `${n} : ${describeError(e, t)}`).join('\n')}
        >
          <TriangleAlert size={12} /> {t('home.orgPrs.failed', { count: failed.length })}
        </p>
      )}
      {repos && !busy && !all.length && !pattern.trim() && withPrs.length > AUTO_LOAD_LIMIT ? (
        <Empty icon={<Filter size={32} />} title={t('home.orgPrs.filterFirst')}>
          <p>{t('home.orgPrs.filterFirstBody', { count: withPrs.length })}</p>
          <button type="button" className="btn small" onClick={() => void load(false, true)}>
            {t('home.orgPrs.loadAll', { count: withPrs.length })}
          </button>
        </Empty>
      ) : !repos || (busy === 'prs' && !all.length) ? (
        <div className="details-loading">
          <Spinner />
        </div>
      ) : !items.length ? (
        <Empty icon={<GitPullRequest size={32} />} title={t('home.orgPrs.empty')}>
          {withPrs.length ? t('home.orgPrs.emptyFiltered') : t('home.orgPrs.emptyBody')}
        </Empty>
      ) : (
        <div className="org-prs-list" ref={scrollRef}>
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
            {virtualizer.getVirtualItems().map((v) => (
              <div
                key={v.key}
                data-index={v.index}
                ref={virtualizer.measureElement}
                className="org-prs-row-wrap"
                style={{ transform: `translateY(${v.start}px)` }}
              >
                <OrgPrRow
                  pr={items[v.index]}
                  mine={items[v.index].author === viewer}
                  viewer={viewer}
                  onOpen={review}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function OrgHeader() {
  const t = useT();
  return (
    <div className="org-prs-head">
      <button
        type="button"
        className="icon-btn"
        title={t('home.orgPrs.back')}
        onClick={() => useOrgPulls.setState({ open: false })}
      >
        <ArrowLeft size={17} />
      </button>
      <h2>{t('home.orgPrs.title')}</h2>
    </div>
  );
}
