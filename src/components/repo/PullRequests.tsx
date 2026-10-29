import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  CornerDownRight,
  ExternalLink,
  GitPullRequest,
  GitMerge,
  GitPullRequestClosed,
  GitPullRequestDraft,
  Layers,
  MessageSquare,
  MessageSquareCode,
  RefreshCw,
  UserRoundPlus,
  X,
  FolderTree,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useChunks } from '../../hooks/useChunks';
import { useShallow } from 'zustand/react/shallow';
import { useLocale, useT, type MessageKey } from '../../i18n';
import { useRepoAccount } from '../../hooks/useRepoAccount';
import { describeError } from '../../i18n/errors';
import { git, repoAccount } from '../../lib/actions';
import { openLink } from '../../lib/openLink';
import { formatTime } from '../../lib/format';
import { groupStacks, stackSummary, type StackEntry } from '../../lib/prStacks';
import type { CheckRun, CheckState, PrFilter, PullRequest, ReviewState } from '../../lib/types';
import { accountsFor, providerName, useAccounts } from '../../store/accounts';
import { useRepos } from '../../store/repos';
import { branchRefsOf } from '../../lib/branchIndex';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { useUi } from '../../store/ui';
import { LinkedText, useLinkRules } from '../LinkedText';
import { openMenu } from '../Menu';
import { Select } from '../Select';
import { Avatar, Empty, Segmented, Spinner } from '../ui';
import { CheckIcon } from './CheckIcon';

const REVIEW: Record<ReviewState, { key: MessageKey; tone: string }> = {
  approved: { key: 'repo.prs.review.approved', tone: 'ok' },
  'changes-requested': { key: 'repo.prs.review.changesRequested', tone: 'error' },
  'review-required': { key: 'repo.prs.review.required', tone: 'warn' },
  commented: { key: 'repo.prs.review.commented', tone: 'info' },
  none: { key: 'repo.prs.review.none', tone: '' },
};

const CHECK: Record<CheckState, { key: MessageKey; tone: string }> = {
  success: { key: 'repo.prs.checks.success', tone: 'ok' },
  failure: { key: 'repo.prs.checks.failure', tone: 'error' },
  pending: { key: 'repo.prs.checks.pending', tone: 'warn' },
  neutral: { key: 'repo.prs.checks.neutral', tone: '' },
  none: { key: 'repo.prs.checks.none', tone: '' },
};

/** Une PR correspond-elle au filtre (titre, auteur, branche, numéro) ? */
const matchesFilter = (pr: PullRequest, query: string) =>
  !query ||
  pr.title.toLowerCase().includes(query) ||
  pr.author.toLowerCase().includes(query) ||
  pr.sourceBranch.toLowerCase().includes(query) ||
  String(pr.number) === query.replace('#', '');

/**
 * Pull requests ouvertes du dépôt, avec relectures et vérifications (CI). Les PR empilées
 * (l'une vise la branche de l'autre) sont regroupées en piles, dans l'ordre de fusion.
 */
export function PullRequests({ path }: { path: string }) {
  const t = useT();
  // Champs des PR seulement : un rechargement des références ou une sélection dans le
  // graphe ne redessine pas la liste.
  const repo = useRepos(
    useShallow((s) => {
      const r = s.repos[path];
      return {
        prFilter: r?.prFilter,
        prs: r?.prs,
        otherPrs: r?.otherPrs,
        prsLoading: r?.prsLoading,
        prFocus: r?.prFocus,
      };
    }),
  );
  const accounts = useAccounts((s) => s.accounts);
  const setRemoteAccount = useAccounts((s) => s.setRemoteAccount);
  const [filter, setFilter] = useState('');
  const stateFilter = repo.prFilter ?? 'open';
  const prs = stateFilter === 'open' ? repo.prs : repo.otherPrs;
  const loading = repo.prsLoading;

  // Remote principal et son compte (choisi pour ce remote, sinon automatique).
  const { remote, accountId } = useRepoAccount(path);
  const hosted = remote?.hosted ?? null;
  const candidates = accountsFor(accounts, hosted);
  // Relecture dans Gitsune : GitHub, GitLab et Azure DevOps.
  const reviewable =
    (hosted?.provider === 'github' ||
      hosted?.provider === 'gitlab' ||
      hosted?.provider === 'azure') &&
    !!prs?.supported &&
    !prs.error;
  // Compte demandé au dernier chargement : la liste est relue si le compte du remote change
  // (choix modifié, ou comptes lus après un premier chargement), une seule fois par compte.
  const requested = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (loading) return;
    const stale =
      !!prs?.accountId &&
      !!accountId &&
      prs.accountId !== accountId &&
      requested.current !== accountId;
    if (prs && !stale) return;
    requested.current = accountId;
    void useRepos.getState().loadPullRequests(path, accountId, stateFilter);
  }, [path, prs, loading, accountId, stateFilter]);

  // Astuce React : deux `useMemo` en chaîne ; le regroupement ne dépend pas du filtre, il
  // n'est recalculé que quand la liste des PR change. Les piles ne concernent que les PR
  // ouvertes : les fermées restent à plat.
  const groups = useMemo(() => {
    const items = prs?.items ?? [];
    const open = items.filter((p) => p.state === 'open');
    const done = items.filter((p) => p.state !== 'open');
    return [...groupStacks(open), ...done.map((pr) => ({ kind: 'single' as const, pr }))];
  }, [prs]);
  const query = filter.trim().toLowerCase();
  const visible = useMemo(
    () =>
      groups.filter((g) =>
        g.kind === 'single'
          ? matchesFilter(g.pr, query)
          : g.entries.some((e) => matchesFilter(e.pr, query)),
      ),
    [groups, query],
  );
  // Centaines de PR (fermées, toutes) : cartes montées par tranches.
  const { limit, more, sentinel } = useChunks(visible.length, `${stateFilter}|${query}`);

  // PR demandée depuis une mention : présente dans la liste chargée ? (sinon : bandeau)
  const focus = repo.prFocus ?? null;
  const focusMissing =
    !!focus && !!prs?.supported && !prs.error && !prs.items.some((p) => p.number === focus.number);
  const clearFocus = () => useRepos.getState().patch(path, { prFocus: null });

  const reload = () =>
    void useRepos.getState().loadPullRequests(path, repoAccount(path), stateFilter);
  // Changer de filtre vide la liste des PR fermées : l'effet ci-dessus la recharge.
  const changeState = (next: PrFilter) =>
    useRepos.getState().patch(path, { prFilter: next, otherPrs: null, prFocus: null });

  return (
    <div className="prs">
      <div className="prs-header">
        <button
          type="button"
          className="icon-btn"
          title={t('repo.prs.back')}
          onClick={() => useRepos.getState().setView(path, { kind: 'graph' })}
        >
          <ArrowLeft size={17} />
        </button>
        <GitPullRequest size={16} className="accent-icon" />
        <h3>{t('repo.prs.title')}</h3>
        {hosted && (
          <span className="badge">
            {providerName(hosted.provider)} · {hosted.owner}/{hosted.name}
          </span>
        )}
        <span className="grow" />
        {hosted && candidates.length > 1 && (
          <Select
            className="prs-account"
            value={accountId ?? candidates[0].id}
            onChange={(id) => {
              // Compte du remote principal : le même que pour ses fetch, pull et push.
              if (remote) setRemoteAccount(path, remote.name, hosted.host, id);
              void useRepos.getState().loadPullRequests(path, id, stateFilter);
            }}
            options={candidates.map((a) => ({ value: a.id, label: `${a.label} (${a.username})` }))}
          />
        )}
        <Segmented<PrFilter>
          value={stateFilter}
          onChange={changeState}
          options={(['open', 'closed', 'all'] as const).map((value) => ({
            value,
            label: t(`repo.prs.stateFilter.${value}`),
          }))}
        />
        <input
          className="input prs-filter"
          placeholder={t('repo.prs.filter')}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <button
          type="button"
          className="icon-btn"
          title={t('repo.prs.refresh')}
          onClick={reload}
          disabled={loading}
        >
          {loading ? <Spinner /> : <RefreshCw size={16} />}
        </button>
      </div>

      <div className="prs-scroll">
        {focusMissing && focus && (
          <div className="pr-focus-missing">
            <GitPullRequest size={15} className="accent-icon" />
            <span className="grow">{t('repo.prs.focusMissing', { number: focus.number })}</span>
            <button type="button" className="btn small" onClick={() => void openLink(focus.url)}>
              <ExternalLink size={14} />{' '}
              {t('issues.openInBrowser', {
                provider: hosted ? providerName(hosted.provider) : 'web',
              })}
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t('repo.prs.focusDismiss')}
              onClick={clearFocus}
            >
              <X size={14} />
            </button>
          </div>
        )}
        {!prs ? (
          <div className="details-loading">
            <Spinner />
          </div>
        ) : !prs.supported ? (
          <Empty icon={<GitPullRequest size={40} />} title={t('repo.prs.unavailable')}>
            {prs.error
              ? describeError(prs.error, t)
              : hosted
                ? t('repo.prs.addAccountHint', {
                    provider: providerName(hosted.provider),
                    host: hosted.host,
                  })
                : t('repo.prs.unknownHost')}
            {hosted && (
              <div className="row-gap">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => useUi.getState().open({ kind: 'accounts' })}
                >
                  <UserRoundPlus size={15} /> {t('repo.prs.addAccount')}
                </button>
              </div>
            )}
          </Empty>
        ) : prs.error ? (
          <Empty icon={<GitPullRequest size={40} />} title={t('repo.prs.hostError')}>
            {describeError(prs.error, t)}
          </Empty>
        ) : !visible.length ? (
          <Empty
            icon={<GitPullRequest size={40} />}
            title={t(
              filter
                ? 'repo.prs.noMatch'
                : stateFilter === 'open'
                  ? 'repo.prs.noOpen'
                  : stateFilter === 'closed'
                    ? 'repo.prs.noClosed'
                    : 'repo.prs.noPrs',
            )}
          />
        ) : (
          <motion.div
            className="pr-list"
            initial="hidden"
            animate="show"
            variants={{ show: { transition: { staggerChildren: 0.03 } } }}
          >
            {visible
              .slice(0, limit)
              .map((group, i) =>
                group.kind === 'single' ? (
                  <PrCard
                    key={group.pr.id}
                    pr={group.pr}
                    path={path}
                    reviewable={reviewable}
                    animated={i < ANIMATED_CARDS}
                  />
                ) : (
                  <PrStack
                    key={`stack-${group.id}`}
                    target={group.target}
                    entries={group.entries}
                    path={path}
                    query={query}
                    reviewable={reviewable}
                  />
                ),
              )}
            {more && <div ref={sentinel} className="list-more" aria-hidden />}
          </motion.div>
        )}
      </div>
    </div>
  );
}

/** Cartes animées (apparition en cascade, déplacement) ; au-delà, pas de mesure de mise en page. */
const ANIMATED_CARDS = 30;
const CARD_VARIANTS = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } };

/**
 * Pile de PR : en-tête avec l'état d'ensemble, puis les PR de la base (1, à fusionner en
 * premier) vers le sommet, reliées par un rail vertical numéroté.
 */
function PrStack({
  target,
  entries,
  path,
  query,
  reviewable,
}: {
  target: string;
  entries: StackEntry[];
  path: string;
  query: string;
  reviewable: boolean;
}) {
  const t = useT();
  const summary = stackSummary(entries);
  const check = CHECK[summary.checks];
  const allApproved = summary.approved === summary.total;
  return (
    <motion.div
      className="pr-stack"
      variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } }}
      layout
    >
      <div className="pr-stack-head">
        <Layers size={15} className="accent-icon" />
        <strong>{t('repo.prs.stack.title')}</strong>
        <span className="muted pr-stack-meta">
          {t('repo.prs.stack.count', { count: summary.total })}
          <ArrowRight size={12} />
          <span className="mono pr-stack-target" title={t('repo.prs.stack.targetTitle')}>
            {target}
          </span>
        </span>
        <span className="grow" />
        <span
          className={`badge ${allApproved ? 'ok' : summary.approved ? 'warn' : ''}`}
          title={t('repo.prs.stack.approvedTitle')}
        >
          <Check size={11} strokeWidth={3} />
          {t('repo.prs.stack.approved', { approved: summary.approved, total: summary.total })}
        </span>
        <span className={`badge ${check.tone}`} title={t(check.key)}>
          <CheckIcon state={summary.checks} size={12} />
          {summary.failing
            ? t('repo.prs.stack.failing', { count: summary.failing })
            : summary.pending
              ? t('repo.prs.stack.pending', { count: summary.pending })
              : t(check.key)}
        </span>
      </div>
      <div className="pr-stack-body">
        {entries.map((entry, i) => (
          <div
            key={entry.pr.id}
            className={`pr-stack-item${i === 0 ? ' first' : ''}${i === entries.length - 1 ? ' last' : ''}`}
            style={{ '--indent': entry.indent } as React.CSSProperties}
          >
            <div className="pr-stack-rail" aria-hidden>
              <span className="pr-stack-step" title={t('repo.prs.stack.stepTitle')}>
                {entry.position}
              </span>
            </div>
            <PrCard
              pr={entry.pr}
              path={path}
              reviewable={reviewable}
              parent={entry.parent}
              dimmed={!matchesFilter(entry.pr, query)}
            />
          </div>
        ))}
      </div>
    </motion.div>
  );
}

/** Carte d'une PR (`memo` : une liste rechargée ne redessine que les cartes changées). */
const PrCard = memo(function PrCard({
  pr,
  path,
  reviewable,
  parent,
  dimmed,
  animated = true,
}: {
  pr: PullRequest;
  path: string;
  /** Relecture dans Gitsune possible (GitHub). */
  reviewable: boolean;
  /** PR sur laquelle celle-ci est empilée (`null` : base de sa pile ; absent : PR isolée). */
  parent?: PullRequest | null;
  /** Ne correspond pas au filtre (mais sa pile, si) : atténuée. */
  dimmed?: boolean;
  /** Apparition en cascade et déplacement animés (les premières cartes seulement). */
  animated?: boolean;
}) {
  const rules = useLinkRules(path);
  const t = useT();
  const locale = useLocale();
  const focused = useRepos((s) => s.repos[path]?.prFocus?.number === pr.number);
  const [open, setOpen] = useState(focused);
  // Carte demandée depuis une mention : dépliée, amenée à l'écran et mise en évidence un
  // instant (l'ouverture se fait au premier rendu ; le défilement après la mise en page).
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focused) return;
    const card = cardRef.current;
    const frame = requestAnimationFrame(() =>
      card?.scrollIntoView({ block: 'center', behavior: 'smooth' }),
    );
    const timer = setTimeout(() => useRepos.getState().patch(path, { prFocus: null }), 2500);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [focused, path]);
  const relative = useSettings((s) => s.relativeDates);
  // Index des branches calculé une fois par liste de références (lib/branchIndex.ts) :
  // une lecture par carte, au lieu de deux parcours de toutes les références à chaque rendu.
  const { local, remote } = useRepos((s) => branchRefsOf(s.repos[path]?.refs, pr.sourceBranch));
  const review = REVIEW[pr.review];
  const check = CHECK[pr.checks];
  const passed = pr.checkRuns.filter((c) => c.state === 'success').length;
  const stacked = parent !== undefined;
  const openReview = () =>
    useRepos.getState().setView(path, { kind: 'pr-review', number: pr.number });

  return (
    <motion.div
      ref={cardRef}
      className={`pr-card${pr.draft ? ' draft' : ''}${stacked ? ' in-stack' : ''}${dimmed ? ' dimmed' : ''}${focused ? ' focused' : ''}`}
      variants={stacked || !animated ? undefined : CARD_VARIANTS}
      layout={animated || stacked}
      onContextMenu={(e) => {
        const copyText = (text: string) => {
          void navigator.clipboard.writeText(text);
          notify.flash(t('repo.menus.copied'));
        };
        const branch = local ?? remote;
        openMenu(e, [
          `#${pr.number} · ${pr.title}`,
          reviewable && {
            label: t('review.open'),
            icon: <MessageSquareCode size={15} />,
            onClick: openReview,
          },
          {
            label: t('repo.prs.openInBrowser'),
            icon: <ExternalLink size={15} />,
            onClick: () => void openLink(pr.url),
          },
          branch && {
            label: t('repo.prs.checkoutTitle', { branch: pr.sourceBranch }),
            onClick: () => void git.checkoutRef(path, branch),
          },
          // Relire sans quitter sa branche : la branche de la PR dans un worktree à part.
          branch && {
            label: t('worktrees.reviewInWorktree'),
            icon: <FolderTree size={15} />,
            onClick: () =>
              useUi.getState().open({ kind: 'worktree', path, branch: branch.shorthand }),
          },
          '-',
          {
            label: t('repo.menus.copyLink'),
            icon: <Copy size={15} />,
            onClick: () => copyText(pr.url),
          },
          { label: t('repo.menus.copyBranch'), onClick: () => copyText(pr.sourceBranch) },
          {
            label: t('repo.menus.copyTitle'),
            onClick: () => copyText(`#${pr.number} ${pr.title}`),
          },
        ]);
      }}
    >
      <div className="pr-main">
        <span
          className={`pr-state ${pr.state !== 'open' ? pr.state : pr.draft ? 'draft' : 'open'}`}
        >
          {pr.state === 'merged' ? (
            <GitMerge size={18} />
          ) : pr.state === 'closed' ? (
            <GitPullRequestClosed size={18} />
          ) : pr.draft ? (
            <GitPullRequestDraft size={18} />
          ) : (
            <GitPullRequest size={18} />
          )}
        </span>
        <div className="pr-text">
          <div className="pr-title">
            {reviewable ? (
              <button
                type="button"
                className="pr-title-link"
                title={t('review.openTitle')}
                onClick={openReview}
              >
                {pr.title}
              </button>
            ) : (
              <span>
                <LinkedText text={pr.title} rules={rules} />
              </span>
            )}
            <span className="faint">#{pr.number}</span>
            {pr.draft && pr.state === 'open' && (
              <span className="badge">{t('repo.prs.draft')}</span>
            )}
            {pr.state === 'merged' && <span className="badge merged">{t('repo.prs.merged')}</span>}
            {pr.state === 'closed' && <span className="badge error">{t('repo.prs.closed')}</span>}
          </div>
          <div className="pr-meta">
            <Avatar name={pr.author} url={pr.authorAvatar} size={16} />
            <span>{pr.author}</span>
            <span className="pr-branches mono">
              {pr.sourceBranch} <ArrowRight size={11} /> {pr.targetBranch}
            </span>
            {parent && (
              <span className="pr-on" title={parent.title}>
                <CornerDownRight size={11} />
                {t('repo.prs.stack.on', { number: parent.number })}
              </span>
            )}
            <span className="faint">
              {t('repo.prs.updated', { when: formatTime(pr.updatedAt, relative) })}
            </span>
          </div>
        </div>
        <div className="pr-badges">
          <span className={`badge ${review.tone}`}>{t(review.key)}</span>
          <button
            type="button"
            className={`badge ${check.tone} pr-checks-btn`}
            title={t(check.key)}
            disabled={!pr.checkRuns.length}
            onClick={() => setOpen(!open)}
          >
            <CheckIcon state={pr.checks} size={12} />
            {pr.checkRuns.length ? `${passed}/${pr.checkRuns.length}` : '—'}
          </button>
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
        </div>
        <div className="pr-actions">
          {pr.reviewers.length > 0 && (
            <span className="pr-reviewers">
              {pr.reviewers.slice(0, 4).map((r) => (
                <span
                  key={r.name}
                  className={`pr-reviewer ${r.state}`}
                  title={t('repo.prs.reviewerState', {
                    name: r.name,
                    state: t(REVIEW[r.state].key),
                  })}
                >
                  <Avatar name={r.name} url={r.avatarUrl} size={20} />
                </span>
              ))}
            </span>
          )}
          {reviewable && (
            <button
              type="button"
              className="btn small pr-review-btn"
              title={t('review.openTitle')}
              onClick={openReview}
            >
              <MessageSquareCode size={13} /> {t('review.open')}
            </button>
          )}
          {(local || remote) && (
            <button
              type="button"
              className="btn small"
              title={t('repo.prs.checkoutTitle', { branch: pr.sourceBranch })}
              onClick={() => void git.checkoutRef(path, (local ?? remote)!)}
            >
              {t('repo.prs.checkout')}
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            title={t('repo.prs.openInBrowser')}
            onClick={() => void openLink(pr.url)}
          >
            <ExternalLink size={15} />
          </button>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="pr-checks"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
          >
            {pr.checkRuns.map((run: CheckRun, i) => (
              <div key={`${run.name}-${i}`} className="pr-check">
                <CheckIcon state={run.state} />
                <span className="grow ellipsis">{run.name}</span>
                {run.url && (
                  <button
                    type="button"
                    className="icon-btn small"
                    title={t('repo.prs.checkDetails')}
                    onClick={() => void openLink(run.url!)}
                  >
                    <ExternalLink size={13} />
                  </button>
                )}
              </div>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
});
