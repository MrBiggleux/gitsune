import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleDashed,
  CircleDot,
  ExternalLink,
  GitPullRequest,
  GitPullRequestDraft,
  MessageSquare,
  RefreshCw,
  UserRoundPlus,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { git, repoAccount } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { formatTime } from '../../lib/format';
import type { CheckRun, CheckState, PullRequest, ReviewState } from '../../lib/types';
import { accountsFor, useAccounts, PROVIDERS } from '../../store/accounts';
import { useRepo, useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { useUi } from '../../store/ui';
import { Avatar, Empty, Spinner } from '../ui';

const REVIEW: Record<ReviewState, { label: string; tone: string }> = {
  approved: { label: 'Approuvée', tone: 'ok' },
  'changes-requested': { label: 'Changements demandés', tone: 'error' },
  'review-required': { label: 'Relecture requise', tone: 'warn' },
  commented: { label: 'Commentée', tone: 'info' },
  none: { label: 'Sans relecture', tone: '' },
};

const CHECK: Record<CheckState, { label: string; tone: string }> = {
  success: { label: 'Vérifications réussies', tone: 'ok' },
  failure: { label: 'Vérifications en échec', tone: 'error' },
  pending: { label: 'Vérifications en cours', tone: 'warn' },
  neutral: { label: 'Vérifications neutres', tone: '' },
  none: { label: 'Aucune vérification', tone: '' },
};

export const CheckIcon = ({ state, size = 14 }: { state: CheckState; size?: number }) =>
  state === 'success' ? (
    <Check size={size} className="tone-ok" strokeWidth={3} />
  ) : state === 'failure' ? (
    <X size={size} className="tone-error" strokeWidth={3} />
  ) : state === 'pending' ? (
    <CircleDot size={size} className="tone-warn pulse" />
  ) : (
    <CircleDashed size={size} className="faint" />
  );

/** Pull requests ouvertes du dépôt, avec relectures et vérifications (CI). */
export function PullRequests({ path }: { path: string }) {
  const repo = useRepo(path);
  const accounts = useAccounts((s) => s.accounts);
  const setRepoAccount = useAccounts((s) => s.setRepoAccount);
  const chosen = useAccounts((s) => s.repoAccounts[path]);
  const [filter, setFilter] = useState('');
  const prs = repo?.prs;
  const loading = repo?.prsLoading;

  const hosted =
    repo?.info?.remotes.find((r) => r.name === 'origin')?.hosted ??
    repo?.info?.remotes[0]?.hosted ??
    null;
  const candidates = accountsFor(accounts, hosted);
  const accountId = repoAccount(path);

  useEffect(() => {
    if (!prs && !loading) void useRepos.getState().loadPullRequests(path, accountId);
  }, [path, prs, loading, accountId]);

  const items = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (prs?.items ?? []).filter(
      (p) =>
        !q ||
        p.title.toLowerCase().includes(q) ||
        p.author.toLowerCase().includes(q) ||
        p.sourceBranch.toLowerCase().includes(q) ||
        String(p.number) === q.replace('#', ''),
    );
  }, [prs, filter]);

  const reload = () => void useRepos.getState().loadPullRequests(path, repoAccount(path));

  return (
    <div className="prs">
      <div className="prs-header">
        <button
          type="button"
          className="icon-btn"
          title="Retour au graphe"
          onClick={() => useRepos.getState().setView(path, { kind: 'graph' })}
        >
          <ArrowLeft size={17} />
        </button>
        <GitPullRequest size={16} className="accent-icon" />
        <h3>Pull requests</h3>
        {hosted && (
          <span className="badge">
            {PROVIDERS[hosted.provider].name} · {hosted.owner}/{hosted.name}
          </span>
        )}
        <span className="grow" />
        {candidates.length > 1 && (
          <select
            className="select prs-account"
            value={chosen ?? candidates[0].id}
            onChange={(e) => {
              setRepoAccount(path, e.target.value);
              void useRepos.getState().loadPullRequests(path, e.target.value);
            }}
          >
            {candidates.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} ({a.username})
              </option>
            ))}
          </select>
        )}
        <input
          className="input prs-filter"
          placeholder="Filtrer"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <button
          type="button"
          className="icon-btn"
          title="Actualiser"
          onClick={reload}
          disabled={loading}
        >
          {loading ? <Spinner /> : <RefreshCw size={16} />}
        </button>
      </div>

      <div className="prs-scroll">
        {!prs ? (
          <div className="details-loading">
            <Spinner />
          </div>
        ) : !prs.supported ? (
          <Empty icon={<GitPullRequest size={40} />} title="Pull requests indisponibles">
            {prs.error ??
              (hosted
                ? `Ajoutez un compte ${PROVIDERS[hosted.provider].name} pour ${hosted.host} afin d’afficher les pull requests.`
                : 'Le remote de ce dépôt n’est pas hébergé sur un service connu (GitHub, Azure DevOps, GitLab).')}
            {hosted && (
              <div className="row-gap">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => useUi.getState().open({ kind: 'accounts' })}
                >
                  <UserRoundPlus size={15} /> Ajouter un compte
                </button>
              </div>
            )}
          </Empty>
        ) : prs.error ? (
          <Empty icon={<GitPullRequest size={40} />} title="Erreur de l’hébergeur">
            {prs.error}
          </Empty>
        ) : !items.length ? (
          <Empty
            icon={<GitPullRequest size={40} />}
            title={filter ? 'Aucune PR ne correspond' : 'Aucune pull request ouverte'}
          />
        ) : (
          <motion.div
            className="pr-list"
            initial="hidden"
            animate="show"
            variants={{ show: { transition: { staggerChildren: 0.03 } } }}
          >
            {items.map((pr) => (
              <PrCard key={pr.id} pr={pr} path={path} />
            ))}
          </motion.div>
        )}
      </div>
    </div>
  );
}

function PrCard({ pr, path }: { pr: PullRequest; path: string }) {
  const [open, setOpen] = useState(false);
  const relative = useSettings((s) => s.relativeDates);
  const refs = useRepo(path)?.refs ?? [];
  const local = refs.find((r) => r.kind === 'local' && r.shorthand === pr.sourceBranch);
  const remote = refs.find(
    (r) => r.kind === 'remote' && r.shorthand.endsWith(`/${pr.sourceBranch}`),
  );
  const review = REVIEW[pr.review];
  const check = CHECK[pr.checks];
  const passed = pr.checkRuns.filter((c) => c.state === 'success').length;

  return (
    <motion.div
      className={`pr-card${pr.draft ? ' draft' : ''}`}
      variants={{ hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } }}
      layout
    >
      <div className="pr-main">
        <span className={`pr-state ${pr.draft ? 'draft' : 'open'}`}>
          {pr.draft ? <GitPullRequestDraft size={18} /> : <GitPullRequest size={18} />}
        </span>
        <div className="pr-text">
          <div className="pr-title">
            <span>{pr.title}</span>
            <span className="faint">#{pr.number}</span>
            {pr.draft && <span className="badge">Brouillon</span>}
          </div>
          <div className="pr-meta">
            <Avatar name={pr.author} url={pr.authorAvatar} size={16} />
            <span>{pr.author}</span>
            <span className="pr-branches mono">
              {pr.sourceBranch} <ArrowRight size={11} /> {pr.targetBranch}
            </span>
            <span className="faint">mise à jour {formatTime(pr.updatedAt, relative)}</span>
          </div>
        </div>
        <div className="pr-badges">
          <span className={`badge ${review.tone}`}>{review.label}</span>
          <button
            type="button"
            className={`badge ${check.tone} pr-checks-btn`}
            title={check.label}
            disabled={!pr.checkRuns.length}
            onClick={() => setOpen(!open)}
          >
            <CheckIcon state={pr.checks} size={12} />
            {pr.checkRuns.length ? `${passed}/${pr.checkRuns.length}` : '—'}
          </button>
          {pr.comments > 0 && (
            <span className="badge" title="Commentaires">
              <MessageSquare size={11} /> {pr.comments}
            </span>
          )}
          {pr.additions !== null && (
            <span className="file-stats">
              <span className="add">+{pr.additions}</span>
              <span className="del">−{pr.deletions}</span>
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
                  title={`${r.name} : ${REVIEW[r.state].label}`}
                >
                  <Avatar name={r.name} url={r.avatarUrl} size={20} />
                </span>
              ))}
            </span>
          )}
          {(local || remote) && (
            <button
              type="button"
              className="btn small"
              title={`Extraire ${pr.sourceBranch}`}
              onClick={() => void git.checkoutRef(path, (local ?? remote)!)}
            >
              Extraire
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            title="Ouvrir dans le navigateur"
            onClick={() => void backend.openUrl(pr.url)}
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
                    title="Détails"
                    onClick={() => void backend.openUrl(run.url!)}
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
}
