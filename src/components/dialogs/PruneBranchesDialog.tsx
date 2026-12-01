import { Eraser } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { branchLabel, mainBranches } from '../../lib/mainBranch';
import {
  isMerged,
  preselected,
  pruneCandidates,
  pruneScope,
  type PruneCandidate,
} from '../../lib/pruneBranches';
import type { MergeState } from '../../lib/types';
import { useRepoSettings } from '../../store/repoSettings';
import { useRepos } from '../../store/repos';
import { errorText } from '../../store/toasts';
import { Modal, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';

const NO_REFS: never[] = [];

/**
 * Nettoyage des branches locales (comme `git branch -D` en série) : celles qui sont
 * fusionnées dans la branche principale (cochées d'office) et celles dont la branche
 * distante a été supprimée (cochées à la main si leur travail n'est pas fusionné). L'état
 * de fusion vient d'un seul appel au moteur, à l'ouverture.
 */
export function PruneBranchesDialog({ dialog, open, onClose }: DialogProps<'prune-branches'>) {
  const t = useT();
  const { path } = dialog;
  const refs = useRepos((s) => s.repos[path]?.refs ?? NO_REFS);
  const develop = useRepos((s) => s.repos[path]?.flow?.develop);
  const configured = useRepoSettings((s) => s.infos[path]?.effective.mainBranch);
  const mains = useMemo(
    () => mainBranches(refs, develop, null, configured),
    [refs, develop, configured],
  );
  const main = mains[0] ? branchLabel(mains[0]) : null;
  const scope = useMemo(() => pruneScope(refs, new Set(mains.map(branchLabel))), [refs, mains]);
  const scopeKey = scope.map((r) => `${r.shorthand}@${r.target}`).join(',');

  // Astuce React : l'état calculé garde la clé de ce qu'il couvre ; une autre clé (branches
  // changées) le rend périmé sans effet de remise à zéro.
  const [computed, setComputed] = useState<{
    key: string;
    states: Map<string, MergeState>;
    error: unknown;
  } | null>(null);
  useEffect(() => {
    let alive = true;
    const names = scope.map((r) => r.shorthand);
    const done = (states: Map<string, MergeState>, error: unknown = null) =>
      alive && setComputed({ key: scopeKey, states, error });
    if (!main || !names.length) {
      done(new Map());
      return;
    }
    backend.mergeStates(path, names, main).then(
      (results) => done(new Map(results.map((r) => [r.branch, r.state]))),
      (error: unknown) => done(new Map(), error),
    );
    return () => {
      alive = false;
    };
    // `scopeKey` résume `scope` (tableau recréé quand les références sont relues).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, main, scopeKey]);
  const ready = computed?.key === scopeKey;
  const candidates = useMemo(
    () => (ready ? pruneCandidates(scope, computed.states) : []),
    [ready, scope, computed],
  );
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const chosen = picked ?? preselected(candidates);
  const toggle = (name: string) => {
    const next = new Set(chosen);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setPicked(next);
  };

  const submit = () => {
    // Suppression forcée (`-D`) pour toutes : `-d` ne compare qu'à la branche courante et
    // refuse une branche fusionnée dans la branche principale depuis une autre branche, ou
    // intégrée par squash ou rebase. Le travail des fusionnées est dans la branche
    // principale ; les autres ont été cochées en connaissance de cause.
    const list = candidates
      .filter((c) => chosen.has(c.name))
      .map((c) => ({ name: c.name, force: true }));
    onClose();
    void git.pruneBranches(path, list);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('dialogs.prune.title')}
      icon={<Eraser size={18} />}
      width={640}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn danger"
            disabled={!ready || chosen.size === 0}
            onClick={submit}
          >
            {t('dialogs.prune.submit', { count: chosen.size })}
          </button>
        </>
      }
    >
      <p className="dialog-lead muted">
        {main ? t('dialogs.prune.lead', { main }) : t('dialogs.prune.noMain')}
      </p>
      {!ready ? (
        <div className="prune-loading">
          <Spinner /> {t('dialogs.prune.computing', { count: scope.length })}
        </div>
      ) : candidates.length === 0 ? (
        <p className="prune-empty">{t('dialogs.prune.empty')}</p>
      ) : (
        <ul className="prune-list">
          {candidates.map((c) => (
            <PruneRow
              key={c.name}
              candidate={c}
              main={main}
              checked={chosen.has(c.name)}
              onToggle={toggle}
            />
          ))}
        </ul>
      )}
      {ready && !!computed.error && (
        <p className="faint">
          {t('dialogs.prune.statesFailed')} {errorText(computed.error)}
        </p>
      )}
      <p className="faint prune-hint">{t('dialogs.prune.hint')}</p>
    </Modal>
  );
}

function PruneRow({
  candidate: c,
  main,
  checked,
  onToggle,
}: {
  candidate: PruneCandidate;
  main: string | null;
  checked: boolean;
  onToggle: (name: string) => void;
}) {
  const t = useT();
  const merged = isMerged(c);
  return (
    <li>
      <label className="check prune-row">
        <input type="checkbox" checked={checked} onChange={() => onToggle(c.name)} />
        <span className="mono prune-name">{c.name}</span>
        <span className="prune-reasons">
          {merged && (
            <span className="prune-chip ok">
              {t(`dialogs.prune.merged.${c.merge!.status as 'merged' | 'squashed' | 'rebased'}`, {
                main: main ?? '',
              })}
            </span>
          )}
          {c.gone && <span className="prune-chip">{t('dialogs.prune.gone')}</span>}
          {!merged && (c.merge?.unmergedCommits ?? 0) > 0 && (
            <span className="prune-chip warn">
              {t('dialogs.prune.unmerged', { count: c.merge!.unmergedCommits })}
            </span>
          )}
        </span>
      </label>
    </li>
  );
}
