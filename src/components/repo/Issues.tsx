import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  CircleDot,
  KanbanSquare,
  MessageSquare,
  Plus,
  RefreshCw,
  Tag,
  UserRound,
  UserRoundPen,
  UserRoundPlus,
  X,
} from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useChunks } from '../../hooks/useChunks';
import { useLocale, useT } from '../../i18n';
import { useRepoAccount } from '../../hooks/useRepoAccount';
import { describeError, type EngineError } from '../../i18n/errors';
import { formatTime } from '../../lib/format';
import { issueFeatures, supportsIssues, userName } from '../../lib/issues';
import type { HostedRepo, Issue, PrFilter } from '../../lib/types';
import { accountsFor, providerName, useAccounts } from '../../store/accounts';
import { useIssues, useRepoIssues, type IssuesTab } from '../../store/issues';
import { useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { LinkedText, useLinkRules } from '../LinkedText';
import { Select } from '../Select';
import { Empty, Segmented, Spinner } from '../ui';
import { IssueDetailPanel } from './IssueDetail';
import { ProjectsPane } from './ProjectBoard';
import {
  AvatarStack,
  HostError,
  IssueStateIcon,
  LabelChip,
  Picker,
  WorkItemType,
} from './IssueParts';
import { issueMenu, labelItems, useHosted } from './issueTools';

/**
 * Issues et tableaux du dépôt (GitHub, GitLab, Azure Boards, Bitbucket) : liste filtrée avec
 * détail à droite, ou tableaux (projets GitHub, tableaux GitLab et Azure ; Bitbucket n'en a
 * pas). Le compte est celui du dépôt, comme pour les pull requests.
 */
export function IssuesView({ path }: { path: string }) {
  const t = useT();
  const data = useRepoIssues(path);
  const accounts = useAccounts((s) => s.accounts);
  const setRemoteAccount = useAccounts((s) => s.setRemoteAccount);
  const hosted = useHosted(path);
  const candidates = accountsFor(accounts, hosted);
  // Remote principal et son compte (choisi pour ce remote, sinon automatique).
  const { remote, accountId } = useRepoAccount(path);
  const store = useIssues.getState();
  const list = data.list;
  const features = issueFeatures(hosted?.provider);
  // Pas de tableaux chez cet hébergeur : l'onglet mémorisé retombe sur la liste.
  const tab = features.boards ? data.tab : 'issues';

  // Compte demandé au dernier chargement : tout est relu si le compte du remote change
  // (choix modifié, ou comptes lus après un premier chargement), une seule fois par compte.
  const requested = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (data.loading) return;
    const stale =
      !!list?.accountId &&
      !!accountId &&
      list.accountId !== accountId &&
      requested.current !== accountId;
    if (list && !stale) return;
    requested.current = accountId;
    void useIssues.getState().load(path);
    if (stale) void useIssues.getState().loadOpen(path);
  }, [path, list, data.loading, accountId]);

  const reload = () => {
    if (tab === 'projects') {
      void store.loadProjects(path);
    } else {
      void store.load(path);
      if (data.selected !== null) void store.loadDetail(path, data.selected);
    }
  };

  return (
    <div className="prs issues">
      <div className="prs-header">
        <button
          type="button"
          className="icon-btn"
          title={t('issues.back')}
          onClick={() => useRepos.getState().setView(path, { kind: 'graph' })}
        >
          <ArrowLeft size={17} />
        </button>
        <CircleDot size={16} className="accent-icon" />
        <h3>{t('issues.title')}</h3>
        {hosted && (
          <span className="badge">
            {providerName(hosted.provider)} · {hosted.owner}/{hosted.name}
          </span>
        )}
        {list?.supported && features.boards && (
          <Segmented<IssuesTab>
            value={tab}
            onChange={(next) => store.patch(path, { tab: next })}
            options={[
              {
                value: 'issues',
                label: (
                  <span className="seg-label">
                    <CircleDot size={13} /> {t('issues.tabs.issues')}
                  </span>
                ),
              },
              {
                value: 'projects',
                label: (
                  <span className="seg-label">
                    <KanbanSquare size={13} /> {t(`issues.tabs.${features.boardsTab}`)}
                  </span>
                ),
              },
            ]}
          />
        )}
        <span className="grow" />
        {hosted && candidates.length > 1 && (
          <Select
            className="prs-account"
            value={accountId ?? candidates[0].id}
            onChange={(id) => {
              // Compte du remote principal : le même que pour ses fetch, pull et push.
              if (remote) setRemoteAccount(path, remote.name, hosted.host, id);
              // Autre compte : autres droits, autre « moi » ; tout est rechargé.
              useIssues.getState().forget(path);
              useIssues.getState().patch(path, { tab });
              void useIssues.getState().loadOpen(path);
            }}
            options={candidates.map((a) => ({ value: a.id, label: `${a.label} (${a.username})` }))}
          />
        )}
        <button
          type="button"
          className="icon-btn"
          title={t('issues.refresh')}
          onClick={reload}
          disabled={data.loading || data.projectsLoading}
        >
          {data.loading || data.projectsLoading ? <Spinner /> : <RefreshCw size={16} />}
        </button>
      </div>

      {!list ? (
        <div className="details-loading">
          <Spinner />
        </div>
      ) : !list.supported ? (
        <Unavailable path={path} hosted={hosted} error={list.error} />
      ) : tab === 'projects' ? (
        <ProjectsPane path={path} />
      ) : list.error && !list.items.length ? (
        <HostError error={list.error} provider={hosted?.provider} />
      ) : (
        <IssuesPane path={path} />
      )}
    </div>
  );
}

/** Pas d'issues : hébergeur non pris en charge, ou aucun compte pour cet hôte. */
function Unavailable({
  hosted,
  error,
}: {
  path: string;
  hosted: HostedRepo | null;
  error: EngineError | null;
}) {
  const t = useT();
  const supported = supportsIssues(hosted?.provider);
  return (
    <Empty icon={<CircleDot size={40} />} title={t('issues.unavailable')}>
      {error
        ? describeError(error, t)
        : !hosted || hosted.provider === 'generic'
          ? t('issues.unknownHost')
          : supported
            ? t('issues.addAccountHint', {
                provider: providerName(hosted.provider),
                host: hosted.host,
              })
            : t('issues.unsupportedHost', { provider: providerName(hosted.provider) })}
      {supported && (
        <div className="row-gap">
          <button
            type="button"
            className="btn primary"
            onClick={() => useUi.getState().open({ kind: 'accounts' })}
          >
            <UserRoundPlus size={15} /> {t('issues.addAccount')}
          </button>
        </div>
      )}
    </Empty>
  );
}

function IssuesPane({ path }: { path: string }) {
  const t = useT();
  const data = useRepoIssues(path);
  const store = useIssues.getState();
  const query = data.query;
  const [text, setText] = useState(query.search);
  const [labelsAnchor, setLabelsAnchor] = useState<HTMLElement | null>(null);
  const list = data.list;
  const items = list?.items ?? [];
  // Centaines d'issues (« charger plus », toutes) : lignes montées par tranches.
  const { limit, more, sentinel } = useChunks(items.length, JSON.stringify(query));

  // Recherche différée : une requête à l'hébergeur quand la saisie se calme.
  useEffect(() => {
    if (text === query.search) return;
    const timer = setTimeout(() => useIssues.getState().setQuery(path, { search: text }), 350);
    return () => clearTimeout(timer);
  }, [text, query.search, path]);

  const openLabels = (anchor: HTMLElement) => {
    setLabelsAnchor(anchor);
    void store.loadMeta(path);
  };
  const filtered =
    query.labels.length > 0 || query.assignedToMe || query.createdByMe || !!query.search.trim();

  return (
    <>
      <div className="issues-filters">
        <Segmented<PrFilter>
          value={query.state}
          onChange={(state) => store.setQuery(path, { state })}
          options={(['open', 'closed', 'all'] as const).map((value) => ({
            value,
            label: t(`issues.stateFilter.${value}`),
          }))}
        />
        <button
          type="button"
          className={`chip-toggle${query.labels.length ? ' on' : ''}`}
          onClick={(e) => openLabels(e.currentTarget)}
          aria-expanded={!!labelsAnchor}
        >
          <Tag size={13} />
          {query.labels.length
            ? t('issues.labelsCount', { count: query.labels.length })
            : t('issues.labelsFilter')}
        </button>
        <button
          type="button"
          className={`chip-toggle${query.assignedToMe ? ' on' : ''}`}
          aria-pressed={query.assignedToMe}
          onClick={() => store.setQuery(path, { assignedToMe: !query.assignedToMe })}
        >
          <UserRound size={13} /> {t('issues.assignedToMe')}
        </button>
        <button
          type="button"
          className={`chip-toggle${query.createdByMe ? ' on' : ''}`}
          aria-pressed={query.createdByMe}
          onClick={() => store.setQuery(path, { createdByMe: !query.createdByMe })}
        >
          <UserRoundPen size={13} /> {t('issues.createdByMe')}
        </button>
        <input
          className="input prs-filter issues-search"
          placeholder={t('issues.search')}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        {filtered && (
          <button
            type="button"
            className="btn ghost small"
            onClick={() => {
              setText('');
              store.setQuery(path, {
                labels: [],
                assignedToMe: false,
                createdByMe: false,
                search: '',
              });
            }}
          >
            <X size={13} /> {t('issues.clearFilters')}
          </button>
        )}
        <span className="grow" />
        {list && list.total > items.length && (
          <span className="faint issues-count">
            {t('issues.shown', { shown: items.length, total: list.total })}
          </span>
        )}
        {data.loading && <Spinner />}
        <button
          type="button"
          className="btn primary small"
          onClick={() => useUi.getState().open({ kind: 'new-issue', path })}
        >
          <Plus size={14} /> {t('issues.newIssue')}
        </button>
      </div>
      {query.labels.length > 0 && (
        <div className="issues-active-labels">
          {query.labels.map((name) => {
            const label = data.meta?.labels.find((l) => l.name === name) ??
              items.flatMap((i) => i.labels).find((l) => l.name === name) ?? {
                name,
                color: '',
                description: null,
              };
            return (
              <button
                key={name}
                type="button"
                className="label-remove"
                title={t('common.remove')}
                onClick={() =>
                  store.setQuery(path, { labels: query.labels.filter((l) => l !== name) })
                }
              >
                <LabelChip label={label} />
                <X size={11} />
              </button>
            );
          })}
        </div>
      )}
      <Picker
        anchor={labelsAnchor}
        items={labelItems(data.meta?.labels ?? [])}
        selected={query.labels}
        onChange={(labels) => store.setQuery(path, { labels })}
        onClose={() => setLabelsAnchor(null)}
      />

      <div className={`issues-body${data.selected !== null ? ' split' : ''}`}>
        <div className="issues-list-scroll">
          {list?.error ? (
            <HostError error={list.error} provider={list.hosted?.provider} />
          ) : !items.length ? (
            <Empty
              icon={<CircleDot size={40} />}
              title={t(
                filtered
                  ? 'issues.noMatch'
                  : query.state === 'open'
                    ? 'issues.noOpen'
                    : query.state === 'closed'
                      ? 'issues.noClosed'
                      : 'issues.noIssues',
              )}
            />
          ) : (
            <motion.div
              className="issue-list"
              initial="hidden"
              animate="show"
              variants={{ show: { transition: { staggerChildren: 0.025 } } }}
            >
              {items.slice(0, limit).map((issue, i) => (
                <IssueRow
                  key={issue.number}
                  issue={issue}
                  path={path}
                  selected={data.selected === issue.number}
                  animated={i < ANIMATED_ROWS}
                />
              ))}
              {more && <div ref={sentinel} className="list-more" aria-hidden />}
            </motion.div>
          )}
        </div>
        <AnimatePresence>
          {data.selected !== null && (
            <IssueDetailPanel key="detail" path={path} number={data.selected} />
          )}
        </AnimatePresence>
      </div>
    </>
  );
}

/** Lignes animées (apparition en cascade, déplacement) ; au-delà, pas de mesure de mise en page. */
const ANIMATED_ROWS = 30;

/** Issue de la liste (`memo` : « charger plus » ne redessine pas les lignes déjà là). */
const IssueRow = memo(function IssueRow({
  issue,
  path,
  selected,
  animated,
}: {
  issue: Issue;
  path: string;
  selected: boolean;
  animated: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const rules = useLinkRules(path);
  const relative = useSettings((s) => s.relativeDates);
  const author = issue.author ? userName(issue.author) : t('issues.ghost');
  return (
    <motion.div
      className={`issue-row${selected ? ' selected' : ''}`}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      variants={animated ? ROW_VARIANTS : undefined}
      layout={animated ? 'position' : false}
      onClick={() => useIssues.getState().select(path, selected ? null : issue.number)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          useIssues.getState().select(path, selected ? null : issue.number);
        }
      }}
      onContextMenu={(e) => issueMenu(e, path, issue, t)}
    >
      <IssueStateIcon issue={issue} />
      <div className="issue-row-text">
        <div className="issue-row-title">
          <span className="issue-title-text">
            <LinkedText text={issue.title} rules={rules} />
          </span>
          {issue.labels.map((l) => (
            <LabelChip key={l.name} label={l} small />
          ))}
        </div>
        <div className="issue-row-meta">
          {issue.state === 'open'
            ? t('issues.opened', {
                number: String(issue.number),
                author,
                when: formatTime(issue.createdAt, relative),
              })
            : t('issues.closedBy', {
                number: String(issue.number),
                when: formatTime(issue.closedAt ?? issue.updatedAt, relative),
              })}
          {issue.workItemType && <WorkItemType kind={issue.workItemType} />}
          {issue.state === 'open' && issue.stateName && (
            <span className="badge issue-state-name">{issue.stateName}</span>
          )}
          {issue.milestone && <span className="badge issue-milestone">{issue.milestone}</span>}
        </div>
      </div>
      <div className="issue-row-side">
        <AvatarStack users={issue.assignees} />
        {issue.comments > 0 && (
          <span className="issue-comments" title={t('issues.comments', { count: issue.comments })}>
            <MessageSquare size={13} /> {issue.comments.toLocaleString(locale)}
          </span>
        )}
      </div>
    </motion.div>
  );
});

const ROW_VARIANTS = { hidden: { opacity: 0, y: 6 }, show: { opacity: 1, y: 0 } };
