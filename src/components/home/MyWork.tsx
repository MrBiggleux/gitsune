import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Archive,
  Check,
  CloudOff,
  Copy,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  RefreshCw,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import { motion } from 'motion/react';
import { memo, useCallback, useEffect, useMemo } from 'react';
import { useT } from '../../i18n';
import { describeError } from '../../i18n/errors';
import { git } from '../../lib/actions';
import { formatTime } from '../../lib/format';
import { openRepo } from '../../lib/open';
import { prHosted, reviewInGitsune } from '../../lib/reviewPr';
import { openLink } from '../../lib/openLink';
import type { BranchWork, OrgPullRequest, RepoWork } from '../../lib/types';
import { useAccounts } from '../../store/accounts';
import { useMyWork } from '../../store/myWork';
import { useRecent } from '../../store/recent';
import { useSettings } from '../../store/settings';
import { notify } from '../../store/toasts';
import { openMenu } from '../Menu';
import { Empty, Spinner } from '../ui';
import { OrgPrRow } from './OrgPrRow';
import { MyJiraIssues } from './MyJiraIssues';
import { useJira } from '../../store/jira';
import { mineSites, useJiraIssues } from '../../store/jiraIssues';

/**
 * « Mon travail » (accueil) : d'un coup d'œil, ce qui est en cours. À gauche, les branches
 * des dépôts récents qui ont des commits à pousser, ou qui n'ont jamais été poussées ; à
 * droite, vos pull requests ouvertes et celles dont on attend votre relecture, sur tous vos
 * comptes. Une PR s'ouvre en relecture dans Gitsune (clone proposé s'il n'y en a pas).
 */
export function MyWork() {
  const t = useT();
  const recents = useRecent((s) => s.repos);
  const myEmails = useSettings((s) => s.myEmails);
  const accounts = useAccounts((s) => s.accounts);
  const repos = useMyWork((s) => s.repos);
  const prs = useMyWork((s) => s.prs);
  const busy = useMyWork((s) => s.busy);
  const error = useMyWork((s) => s.error);
  const paths = useMemo(() => recents.map((r) => r.path), [recents]);

  const load = useCallback(
    (force: boolean) => {
      void useMyWork.getState().load(paths, myEmails, force);
      // Tickets Jira assignés (sites connectés seulement), en parallèle.
      void useJiraIssues.getState().loadMine(force);
    },
    [paths, myEmails],
  );
  const jiraSites = useJira((s) => s.sites);
  const jiraMine = useJiraIssues((s) => s.mine);
  const jiraBusy = useJiraIssues((s) => s.mineBusy);
  const jiraCount = useMemo(
    () => mineSites(jiraSites).reduce((n, site) => n + (jiraMine[site.id]?.issues.length ?? 0), 0),
    [jiraSites, jiraMine],
  );
  const hasJira = useMemo(() => mineSites(jiraSites).length > 0, [jiraSites]);
  useEffect(() => {
    load(false);
  }, [load]);

  const pending = useMemo(
    () => (repos ?? []).filter((r) => !r.missing && (r.branches.length > 0 || r.stashes > 0)),
    [repos],
  );
  // Une PR s'ouvre en relecture dans Gitsune : dans son clone local (récents, espaces de
  // travail), sinon après l'avoir cloné ; une PR d'un hébergeur inconnu, dans le navigateur.
  // Astuce React : une fonction par compte, créée une fois (`useMemo`), garde stables les
  // props des lignes `memo`.
  const openers = useMemo(() => {
    const out: Record<string, (pr: OrgPullRequest) => void> = {};
    for (const account of accounts) {
      out[account.id] = (pr) => {
        const hosted = prHosted(account, pr.repo, null);
        if (hosted) void reviewInGitsune(hosted, pr.number, account.id);
        else void openLink(pr.url);
      };
    }
    return out;
  }, [accounts]);

  const branchCount = pending.reduce((n, r) => n + r.branches.length, 0);
  const authored = (prs ?? []).flatMap((p) => p.authored.map((pr) => ({ pr, account: p })));
  const reviews = (prs ?? []).flatMap((p) => p.reviewRequested.map((pr) => ({ pr, account: p })));
  const failures = (prs ?? []).filter((p) => p.error);
  const login = (accountId: string) => accounts.find((a) => a.id === accountId)?.username ?? '';

  return (
    <div className="my-work">
      <div className="org-prs-head">
        <button
          type="button"
          className="icon-btn"
          title={t('home.myWork.back')}
          onClick={() => useMyWork.setState({ open: false })}
        >
          <ArrowLeft size={17} />
        </button>
        <h2>{t('home.myWork.title')}</h2>
        <span className="org-prs-summary faint">
          {[
            t('home.myWork.summaryBranches', { count: branchCount }),
            t('home.myWork.summaryPrs', { count: authored.length }),
            t('home.myWork.summaryReviews', { count: reviews.length }),
            hasJira && t('jira.mineSummary', { count: jiraCount }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <span className="grow" />
        <button
          type="button"
          className="icon-btn"
          title={t('home.myWork.refresh')}
          disabled={busy.repos || busy.prs || jiraBusy}
          onClick={() => load(true)}
        >
          {busy.repos || busy.prs || jiraBusy ? <Spinner size={15} /> : <RefreshCw size={16} />}
        </button>
      </div>
      {error && (
        <p className="my-work-error">
          <TriangleAlert size={14} /> {describeError(error, t)}
        </p>
      )}

      <div className="my-work-grid">
        <section className="my-work-col">
          <h3>
            <Upload size={15} /> {t('home.myWork.toPush')}
          </h3>
          {!repos ? (
            <div className="details-loading">
              <Spinner />
            </div>
          ) : pending.length === 0 ? (
            <Empty icon={<Check size={30} />} title={t('home.myWork.allPushed')}>
              {t('home.myWork.allPushedHint', { count: paths.length })}
            </Empty>
          ) : (
            pending.map((repo, i) => <RepoCard key={repo.path} repo={repo} index={i} />)
          )}

          {/* Tickets Jira assignés : avec le travail local, toujours visibles sans défiler
              (la colonne des pull requests peut être très longue). */}
          <MyJiraIssues />
        </section>

        <section className="my-work-col">
          <h3>
            <GitPullRequest size={15} /> {t('home.myWork.myPrs')}
            <span className="side-count">{authored.length}</span>
          </h3>
          {failures.map((f) => (
            <p key={f.accountId} className="my-work-error">
              <TriangleAlert size={14} />
              {t('home.myWork.accountFailed', {
                account: accounts.find((a) => a.id === f.accountId)?.label ?? f.accountId,
              })}
              {f.error && <span className="faint"> — {describeError(f.error, t)}</span>}
            </p>
          ))}
          {!prs ? (
            <div className="details-loading">
              <Spinner />
            </div>
          ) : accounts.every((a) => !a.hasToken) ? (
            <Empty icon={<GitPullRequest size={30} />} title={t('home.myWork.noAccount')}>
              {t('home.myWork.noAccountHint')}
            </Empty>
          ) : authored.length === 0 ? (
            <p className="muted my-work-none">{t('home.myWork.noPrs')}</p>
          ) : (
            <div className="my-work-prs">
              {authored.map(({ pr, account }) => (
                <OrgPrRow
                  key={`${account.accountId}:${pr.repo}:${pr.number}`}
                  pr={pr}
                  mine={false}
                  viewer={login(account.accountId)}
                  onOpen={openers[account.accountId]}
                />
              ))}
            </div>
          )}

          <h3>
            <GitPullRequest size={15} /> {t('home.myWork.reviews')}
            <span className="side-count">{reviews.length}</span>
          </h3>
          {prs && reviews.length === 0 ? (
            <p className="muted my-work-none">{t('home.myWork.noReviews')}</p>
          ) : (
            <div className="my-work-prs">
              {reviews.map(({ pr, account }) => (
                <OrgPrRow
                  key={`${account.accountId}:${pr.repo}:${pr.number}`}
                  pr={pr}
                  mine={false}
                  viewer={login(account.accountId)}
                  onOpen={openers[account.accountId]}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/** Dépôt et ses branches en attente. */
const RepoCard = memo(function RepoCard({ repo, index }: { repo: RepoWork; index: number }) {
  const t = useT();
  return (
    <motion.div
      className="my-work-repo"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, delay: Math.min(index, 8) * 0.03 }}
    >
      <button
        type="button"
        className="my-work-repo-head"
        title={repo.path}
        onClick={() => void openRepo(repo.path)}
      >
        <FolderGit2 size={15} />
        <span className="my-work-repo-name">{repo.name}</span>
        {repo.branch && <span className="faint mono">{repo.branch}</span>}
        <span className="grow" />
        {repo.stashes > 0 && (
          <span className="badge" title={t('home.myWork.stashesTitle')}>
            <Archive size={11} /> {t('home.myWork.stashes', { count: repo.stashes })}
          </span>
        )}
      </button>
      {repo.branches.map((b) => (
        <BranchRow key={b.name} path={repo.path} branch={b} />
      ))}
    </motion.div>
  );
});

const BranchRow = memo(function BranchRow({ path, branch }: { path: string; branch: BranchWork }) {
  const t = useT();
  const relative = useSettings((s) => s.relativeDates);
  const menu = (e: React.MouseEvent) =>
    openMenu(e, [
      `#${branch.name}`,
      branch.current &&
        branch.ahead > 0 && {
          label: t('home.myWork.push'),
          icon: <Upload size={15} />,
          onClick: () => void git.push(path),
        },
      {
        label: t('home.myWork.openRepo'),
        icon: <FolderGit2 size={15} />,
        onClick: () => void openRepo(path),
      },
      {
        label: t('repo.menus.copyBranch'),
        icon: <Copy size={15} />,
        onClick: () => {
          void navigator.clipboard.writeText(branch.name);
          notify.flash(t('repo.menus.copied'));
        },
      },
    ]);
  return (
    <div className="my-work-branch" onContextMenu={menu} onDoubleClick={() => void openRepo(path)}>
      <span className="side-icon">
        {branch.current ? <Check size={13} /> : <GitBranch size={13} />}
      </span>
      <span className="my-work-branch-text">
        <span className="my-work-branch-name mono">{branch.name}</span>
        {branch.lastCommit && (
          <span className="faint my-work-branch-commit">
            {branch.lastCommit.summary} · {formatTime(branch.lastCommit.time, relative)}
          </span>
        )}
      </span>
      {branch.ahead > 0 && (
        <span
          className="side-track ahead"
          title={t('repo.sidebar.toPush', { count: branch.ahead })}
        >
          <ArrowUp size={11} />
          <span className="badge-num">{branch.ahead}</span>
        </span>
      )}
      {branch.behind > 0 && (
        <span
          className="side-track behind"
          title={t('repo.sidebar.toPull', { count: branch.behind })}
        >
          <ArrowDown size={11} />
          <span className="badge-num">{branch.behind}</span>
        </span>
      )}
      {!branch.upstream && (
        <span
          className="badge warn"
          title={t(branch.gone ? 'home.myWork.goneTitle' : 'home.myWork.neverPushedTitle')}
        >
          <CloudOff size={11} /> {t(branch.gone ? 'home.myWork.gone' : 'home.myWork.neverPushed')}
        </span>
      )}
      {branch.current && branch.ahead > 0 && (
        <button
          type="button"
          className="btn small"
          onClick={(e) => {
            e.stopPropagation();
            void git.push(path);
          }}
        >
          <Upload size={13} /> {t('home.myWork.push')}
        </button>
      )}
    </div>
  );
});
