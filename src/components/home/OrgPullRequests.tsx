import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  ExternalLink,
  Filter,
  GitPullRequest,
  GitPullRequestDraft,
  MessageSquare,
  RefreshCw,
  Search,
  TriangleAlert,
} from 'lucide-react';
import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useT, type MessageKey } from '../../i18n';
import { describeError } from '../../i18n/errors';
import { formatTime } from '../../lib/format';
import { openLink } from '../../lib/openLink';
import type { OrgPullRequest, ReviewState } from '../../lib/types';
import { useAccounts } from '../../store/accounts';
import {
  AUTO_LOAD_LIMIT,
  matchedRepos,
  orgKey,
  useOrgPulls,
  type OrgPrFilter,
  type OrgPrSort,
} from '../../store/orgPulls';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { openMenu } from '../Menu';
import { CheckIcon } from '../repo/CheckIcon';
import { Select } from '../Select';
import { Avatar, Empty, Segmented, Spinner, Switch } from '../ui';

const REVIEW: Record<ReviewState, { key: MessageKey; tone: string }> = {
  approved: { key: 'repo.prs.review.approved', tone: 'ok' },
  'changes-requested': { key: 'repo.prs.review.changesRequested', tone: 'error' },
  'review-required': { key: 'repo.prs.review.required', tone: 'warn' },
  commented: { key: 'repo.prs.review.commented', tone: 'info' },
  none: { key: 'repo.prs.review.none', tone: '' },
};

/** Délai avant de lire les dépôts ajoutés par le filtre (le temps de finir la saisie). */
const PATTERN_DELAY = 600;

/**
 * Pull requests ouvertes de toute une organisation GitHub (accueil) : dépôts filtrés par
 * nom (`equipe-*`, `!*-legacy`…), puis toutes leurs PR dans une liste virtualisée, avec
 * les filtres « à relire par moi » et « les miennes ». Seuls les dépôts qui ont des PR
 * ouvertes sont interrogés, par lots.
 */
export function OrgPullRequests() {
  const t = useT();
  const accounts = useAccounts((s) => s.accounts);
  const github = useMemo(() => accounts.filter((a) => a.provider === 'github'), [accounts]);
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

  // Compte GitHub choisi d'office (celui de l'organisation, sinon le premier).
  useEffect(() => {
    if (accountId && github.some((a) => a.id === accountId)) return;
    const first = github.find((a) => a.organization) ?? github[0];
    if (first) set({ accountId: first.id, owner: first.organization ?? null });
  }, [accountId, github, set]);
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

  if (!github.length) {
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
          options={github.map((a) => ({ value: a.id, label: `${a.label} (${a.username})` }))}
          aria-label={t('home.orgPrs.account')}
        />
        <Select
          value={owner ?? ''}
          onChange={(o) => set({ owner: o })}
          options={(owners ?? (owner ? [owner] : [])).map((o) => ({ value: o, label: o }))}
          placeholder={busy === 'owners' ? t('home.orgPrs.loadingOwners') : '—'}
          aria-label={t('home.orgPrs.owner')}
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
          title={failed.map(([n, m]) => `${n} : ${m}`).join('\n')}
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
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** La PR attend-elle la relecture du compte connecté ? */
const awaitsMe = (pr: OrgPullRequest, viewer: string) =>
  pr.reviewers.some((r) => r.name === viewer && r.state === 'review-required');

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

/** Ligne d'une PR (astuce React : `memo`, seules les lignes changées se redessinent). */
export const OrgPrRow = memo(function OrgPrRow({
  pr,
  mine,
  viewer,
  onOpen,
}: {
  pr: OrgPullRequest;
  mine: boolean;
  viewer: string;
  /** Ouverture (par défaut : dans le navigateur). */
  onOpen?: (pr: OrgPullRequest) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const relative = useSettings((s) => s.relativeDates);
  const review = REVIEW[pr.review];
  const forMe = awaitsMe(pr, viewer);
  const copy = (text: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('repo.menus.copied'));
  };
  return (
    <button
      type="button"
      className={`org-pr${pr.draft ? ' draft' : ''}${forMe ? ' for-me' : ''}`}
      title={onOpen ? undefined : t('repo.prs.openInBrowser')}
      onClick={() => (onOpen ? onOpen(pr) : void openLink(pr.url))}
      onContextMenu={(e) =>
        openMenu(e, [
          `#${pr.repo} #${pr.number}`,
          {
            label: t('repo.prs.openInBrowser'),
            icon: <ExternalLink size={15} />,
            onClick: () => void openLink(pr.url),
          },
          {
            label: t('repo.menus.copyLink'),
            icon: <Copy size={15} />,
            onClick: () => copy(pr.url),
          },
          { label: t('repo.menus.copyBranch'), onClick: () => copy(pr.sourceBranch) },
        ])
      }
    >
      <span className={`pr-state ${pr.draft ? 'draft' : 'open'}`}>
        {pr.draft ? <GitPullRequestDraft size={16} /> : <GitPullRequest size={16} />}
      </span>
      <span className="org-pr-text">
        <span className="org-pr-title">
          <span className="badge mono org-pr-repo">{pr.repo}</span>
          <span className="ellipsis">{pr.title}</span>
          <span className="faint">#{pr.number}</span>
          {pr.draft && <span className="badge">{t('repo.prs.draft')}</span>}
          {mine && <span className="badge info">{t('home.orgPrs.mineBadge')}</span>}
        </span>
        <span className="org-pr-meta faint">
          <Avatar name={pr.author} url={pr.authorAvatar} size={14} />
          <span>{pr.author}</span>
          <span className="mono ellipsis">
            {pr.sourceBranch} <ArrowRight size={10} /> {pr.targetBranch}
          </span>
          <span>{t('repo.prs.updated', { when: formatTime(pr.updatedAt, relative) })}</span>
        </span>
      </span>
      <span className="org-pr-badges">
        {forMe ? (
          <span className="badge warn">{t('home.orgPrs.awaitsYou')}</span>
        ) : (
          review.tone && <span className={`badge ${review.tone}`}>{t(review.key)}</span>
        )}
        <span className="org-pr-check" title={t(`repo.prs.checks.${pr.checks}` as MessageKey)}>
          <CheckIcon state={pr.checks} size={13} />
        </span>
        {pr.comments > 0 && (
          <span className="badge" title={t('repo.prs.comments')}>
            <MessageSquare size={11} /> {pr.comments.toLocaleString(locale)}
          </span>
        )}
        {pr.additions !== null && (
          <span className="file-stats">
            <span className="add">+{pr.additions.toLocaleString(locale)}</span>
            <span className="del">−{(pr.deletions ?? 0).toLocaleString(locale)}</span>
          </span>
        )}
      </span>
    </button>
  );
});
