import {
  ArrowUpFromLine,
  ChevronsDown,
  ChevronsUp,
  Minus,
  Plus,
  Swords,
  Undo2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { plural } from '../../lib/format';
import type { FileChange } from '../../lib/types';
import { useRepo, useRepos } from '../../store/repos';
import { openMenu } from '../Menu';
import { Kbd } from '../ui';
import { FileList } from './FileList';

/** Brouillons de message de commit, par dépôt (gardés en changeant d'onglet). */
const drafts = new Map<string, { summary: string; body: string }>();

/**
 * Modifications en cours : fichiers non indexés et indexés (boutons au survol, tout
 * indexer…), conflits, et zone de commit (résumé, description, modifier le dernier commit).
 */
export function WorkingTree({ path }: { path: string }) {
  const repo = useRepo(path);
  const [summary, setSummary] = useState(() => drafts.get(path)?.summary ?? '');
  const [body, setBody] = useState(() => drafts.get(path)?.body ?? '');
  const [amend, setAmend] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    drafts.set(path, { summary, body });
  }, [path, summary, body]);

  const status = repo?.status;
  const info = repo?.info;
  if (!status || !info) return null;

  const view = repo.view;
  const selected = view.kind === 'diff' && view.target.kind === 'workdir' ? view.target : null;
  const open = (file: FileChange, staged: boolean) =>
    useRepos
      .getState()
      .setView(path, { kind: 'diff', target: { kind: 'workdir', path: file.path, staged } });

  const toggleAmend = async (on: boolean) => {
    setAmend(on);
    if (on && !summary.trim()) {
      const message = await backend.headMessage(path).catch(() => '');
      const [first, ...rest] = message.split('\n');
      setSummary(first);
      setBody(rest.join('\n').trim());
    }
  };

  const message = body.trim() ? `${summary.trim()}\n\n${body.trim()}` : summary.trim();
  const canCommit =
    !!summary.trim() &&
    (status.staged.length > 0 || amend) &&
    status.conflicted.length === 0 &&
    !busy;

  const commit = async (push: boolean) => {
    if (!canCommit) return;
    setBusy(true);
    const id = await git.commit(path, message, amend);
    setBusy(false);
    if (!id) return;
    setSummary('');
    setBody('');
    setAmend(false);
    drafts.delete(path);
    if (push) await git.push(path, amend);
  };

  const fileMenu = (staged: boolean) => (e: React.MouseEvent, file: FileChange) =>
    openMenu(e, [
      staged
        ? {
            label: 'Désindexer',
            icon: <Minus size={15} />,
            onClick: () => void git.unstage(path, [file.path]),
          }
        : {
            label: 'Indexer',
            icon: <Plus size={15} />,
            onClick: () => void git.stage(path, [file.path]),
          },
      !staged && {
        label: 'Abandonner les modifications…',
        icon: <Undo2 size={15} />,
        danger: true,
        onClick: () => git.discard(path, [file.path]),
      },
      '-',
      { label: 'Copier le chemin', onClick: () => void navigator.clipboard.writeText(file.path) },
      { label: 'Ouvrir le fichier', onClick: () => void backend.openPath(`${path}/${file.path}`) },
    ]);

  return (
    <div className="wip-panel">
      {status.conflicted.length > 0 && (
        <div className="wip-section conflicts">
          <div className="wip-section-head">
            <Swords size={14} />
            <span className="grow">
              {plural(status.conflicted.length, 'fichier en conflit', 'fichiers en conflit')}
            </span>
            <button
              type="button"
              className="btn small primary"
              onClick={() => useRepos.getState().setView(path, { kind: 'conflicts', file: null })}
            >
              Résoudre
            </button>
          </div>
          <FileList
            files={status.conflicted}
            onOpen={(file) =>
              useRepos.getState().setView(path, { kind: 'conflicts', file: file.path })
            }
          />
        </div>
      )}

      <div className="wip-section">
        <div className="wip-section-head">
          <span className="grow">
            Non indexés <span className="faint">{status.unstaged.length}</span>
          </span>
          {status.unstaged.length > 0 && (
            <>
              <button
                type="button"
                className="btn small ghost"
                title="Tout abandonner"
                onClick={() =>
                  git.discard(
                    path,
                    status.unstaged.map((f) => f.path),
                  )
                }
              >
                <Undo2 size={13} />
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() =>
                  void git.stage(
                    path,
                    status.unstaged.map((f) => f.path),
                  )
                }
              >
                <ChevronsDown size={14} /> Tout indexer
              </button>
            </>
          )}
        </div>
        <div className="wip-files">
          <FileList
            files={status.unstaged}
            selected={selected && !selected.staged ? selected.path : null}
            onOpen={(f) => open(f, false)}
            onContextMenu={fileMenu(false)}
            actions={(f) => (
              <>
                <button
                  type="button"
                  className="icon-btn small"
                  title="Abandonner"
                  onClick={() => git.discard(path, [f.path])}
                >
                  <Undo2 size={13} />
                </button>
                <button
                  type="button"
                  className="icon-btn small"
                  title="Indexer"
                  onClick={() => void git.stage(path, [f.path])}
                >
                  <Plus size={14} />
                </button>
              </>
            )}
          />
          {!status.unstaged.length && (
            <div className="wip-empty">Aucune modification non indexée</div>
          )}
        </div>
      </div>

      <div className="wip-section">
        <div className="wip-section-head">
          <span className="grow">
            Indexés <span className="faint">{status.staged.length}</span>
          </span>
          {status.staged.length > 0 && (
            <button
              type="button"
              className="btn small"
              onClick={() =>
                void git.unstage(
                  path,
                  status.staged.map((f) => f.path),
                )
              }
            >
              <ChevronsUp size={14} /> Tout désindexer
            </button>
          )}
        </div>
        <div className="wip-files">
          <FileList
            files={status.staged}
            selected={selected?.staged ? selected.path : null}
            onOpen={(f) => open(f, true)}
            onContextMenu={fileMenu(true)}
            actions={(f) => (
              <button
                type="button"
                className="icon-btn small"
                title="Désindexer"
                onClick={() => void git.unstage(path, [f.path])}
              >
                <Minus size={14} />
              </button>
            )}
          />
          {!status.staged.length && (
            <div className="wip-empty">Indexez des fichiers pour les commiter</div>
          )}
        </div>
      </div>

      <div
        className="commit-box"
        onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && void commit(false)}
      >
        <div className="commit-summary-field">
          <input
            className="input"
            placeholder={info.state === 'merge' ? 'Message de fusion' : 'Résumé du commit'}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
          <span className={`commit-count${summary.length > 72 ? ' over' : ''}`}>
            {summary.length}
          </span>
        </div>
        <textarea
          className="textarea"
          rows={3}
          placeholder="Description (facultative)"
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <div className="commit-actions">
          <label className="check" title="Remplacer le dernier commit (amend)">
            <input
              type="checkbox"
              checked={amend}
              disabled={info.head.unborn}
              onChange={(e) => void toggleAmend(e.target.checked)}
            />
            Modifier le dernier
          </label>
          <span className="grow" />
          {info.remotes.length > 0 && (
            <button
              type="button"
              className="btn small ghost"
              disabled={!canCommit}
              title="Commiter puis pousser"
              onClick={() => void commit(true)}
            >
              <ArrowUpFromLine size={14} />
            </button>
          )}
          <button
            type="button"
            className="btn primary"
            disabled={!canCommit}
            onClick={() => void commit(false)}
            title="Ctrl+Entrée"
          >
            {amend
              ? 'Modifier'
              : status.staged.length
                ? `Commiter ${status.staged.length}`
                : 'Commiter'}
            <Kbd>Ctrl ↵</Kbd>
          </button>
        </div>
      </div>
    </div>
  );
}
