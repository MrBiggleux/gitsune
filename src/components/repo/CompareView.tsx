import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowLeft,
  ArrowLeftRight,
  ClipboardCopy,
  Download,
  FileDown,
  GitCompareArrows,
  RefreshCw,
} from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import type { CompareMode, Comparison, FileChange } from '../../lib/types';
import { useLayout } from '../../store/layout';
import { useRepo, useRepos } from '../../store/repos';
import { errorText, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { Combobox } from '../Select';
import { Splitter } from '../Splitter';
import { Empty, Segmented, Spinner } from '../ui';
import { DiffView } from './DiffView';
import { StatusLetter } from './FileList';

const shortId = (id: string) => id.slice(0, 7);

/** Dernier résultat reçu, avec la demande (révisions, mode) à laquelle il répond. */
type Result = { key: string } & (
  { state: 'error'; message: string } | { state: 'done'; data: Comparison }
);

/**
 * Comparaison de deux révisions (branches, tags, commits, `stash@{n}`) : les fichiers qui
 * diffèrent, le diff de chacun, et des actions sur ceux qu'on coche : les extraire dans la
 * copie de travail (préparer un hotfix), copier leurs chemins, copier ou enregistrer leur
 * patch. `from` : la base ; `to` : ce qu'on compare à la base (et qu'on extrait).
 */
export function CompareView({
  path,
  from,
  to,
  mode,
}: {
  path: string;
  from: string;
  to: string;
  mode: CompareMode;
}) {
  const t = useT();
  const repo = useRepo(path);
  // Champs en cours de saisie ; la comparaison suit les valeurs validées (props).
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  const [result, setResult] = useState<Result | null>(null);
  const [reload, setReload] = useState(0);
  // Astuce React : « en cours » se déduit (le résultat répond-il à la demande actuelle ?)
  // au lieu d'un état mis à jour dans l'effet, qui ferait un rendu de plus.
  const key = `${from}\u0000${to}\u0000${mode}\u0000${reload}`;
  const loaded =
    !from || !to
      ? ({ state: 'idle' } as const)
      : result?.key !== key
        ? ({ state: 'loading' } as const)
        : result;
  const [current, setCurrent] = useState<string | null>(null);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [filter, setFilter] = useState('');
  const listWidth = useLayout((s) => s.sizes.compareFiles);

  const setView = (next: { from?: string; to?: string; mode?: CompareMode }) =>
    useRepos.getState().setView(path, {
      kind: 'compare',
      from: (next.from ?? from).trim(),
      to: (next.to ?? to).trim(),
      mode: next.mode ?? mode,
    });

  // Suggestions : HEAD, branches locales et distantes, tags, stashs.
  const suggestions = useMemo(() => {
    const refs = repo?.refs ?? [];
    const names = (kind: string) => refs.filter((r) => r.kind === kind).map((r) => r.shorthand);
    return [
      'HEAD',
      ...names('local'),
      ...names('remote'),
      ...names('tag'),
      ...(repo?.stashes ?? []).map((s) => `stash@{${s.index}}`),
    ];
  }, [repo?.refs, repo?.stashes]);

  // Astuce React : `ignore` écarte la réponse d'une comparaison remplacée entre-temps
  // (révision changée pendant le calcul).
  useEffect(() => {
    if (!from || !to) return;
    let ignore = false;
    backend.compare(path, from, to, mode).then(
      (data) => {
        if (ignore) return;
        setResult({ key, state: 'done', data });
        setCurrent((c) =>
          c && data.files.some((f) => f.path === c) ? c : (data.files[0]?.path ?? null),
        );
        setChecked(
          (prev) => new Set([...prev].filter((p) => data.files.some((f) => f.path === p))),
        );
      },
      (error: unknown) => !ignore && setResult({ key, state: 'error', message: errorText(error) }),
    );
    return () => {
      ignore = true;
    };
  }, [path, from, to, mode, key]);

  const data = loaded.state === 'done' ? loaded.data : null;
  const files = useMemo(() => {
    const all = data?.files ?? [];
    const needle = filter.trim().toLowerCase();
    return needle ? all.filter((f) => f.path.toLowerCase().includes(needle)) : all;
  }, [data, filter]);
  const picked = useMemo(
    () => (data?.files ?? []).filter((f) => checked.has(f.path)).map((f) => f.path),
    [data, checked],
  );
  const allChecked = files.length > 0 && files.every((f) => checked.has(f.path));
  const toggleAll = () =>
    setChecked((prev) => {
      const next = new Set(prev);
      for (const f of files) {
        if (allChecked) next.delete(f.path);
        else next.add(f.path);
      }
      return next;
    });
  const toggle = (file: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });

  const currentFile = data?.files.find((f) => f.path === current) ?? null;

  /** Extrait les fichiers cochés (version de `to`) dans la copie de travail. */
  const extract = () => {
    if (!data || !picked.length) return;
    // Fichiers modifiés localement parmi eux : leurs modifications seront remplacées.
    const status = repo?.status;
    const local = new Set(
      [...(status?.staged ?? []), ...(status?.unstaged ?? [])].map((f) => f.path),
    );
    const touched = picked.filter((f) => local.has(f));
    const removed = data.files.filter((f) => checked.has(f.path) && f.status === 'deleted').length;
    confirm({
      title: t('compare.extractTitle', { count: picked.length }),
      message: [
        t('compare.extractMessage', { rev: data.to.rev }),
        removed > 0 && t('compare.extractRemoved', { count: removed }),
        touched.length > 0 &&
          t('compare.extractLocal', {
            count: touched.length,
            files: touched.slice(0, 5).join(', ') + (touched.length > 5 ? '…' : ''),
          }),
      ]
        .filter(Boolean)
        .join('\n\n'),
      confirm: t('compare.extract'),
      danger: touched.length > 0,
      onConfirm: () => void git.checkoutFiles(path, data.to.rev, picked),
    });
  };

  const copyText = (text: string, done: string) =>
    void navigator.clipboard.writeText(text).then(() => notify.flash(done));
  const copyPatch = async () => {
    if (!data) return;
    const patch = await backend
      .comparePatch(path, data.from.rev, data.to.rev, mode, picked)
      .catch((error: unknown) => {
        notify.error(t('compare.patchFailed'), error, { path });
        return null;
      });
    if (patch !== null) copyText(patch, t('compare.patchCopied'));
  };
  const savePatch = async () => {
    if (!data) return;
    const name = `${data.from.rev}..${data.to.rev}`.replace(/[^\w.-]+/g, '-');
    const saved = await backend
      .saveComparePatch(
        path,
        data.from.rev,
        data.to.rev,
        mode,
        picked,
        `${name}.patch`,
        t('compare.savePatch'),
      )
      .catch((error: unknown) => {
        notify.error(t('compare.patchFailed'), error, { path });
        return null;
      });
    if (saved) notify.success(t('compare.patchSaved'), saved, { path });
  };

  return (
    <div className="compare-view">
      <header className="compare-head">
        <button
          type="button"
          className="icon-btn"
          title={t('compare.back')}
          aria-label={t('compare.back')}
          onClick={() => useRepos.getState().setView(path, { kind: 'graph' })}
        >
          <ArrowLeft size={16} />
        </button>
        <GitCompareArrows size={16} className="compare-head-icon" />
        <form
          className="compare-revs"
          onSubmit={(e) => {
            e.preventDefault();
            setView({ from: draftFrom, to: draftTo });
          }}
        >
          <label className="compare-rev">
            <span className="faint">{t('compare.from')}</span>
            <Combobox
              value={draftFrom}
              onChange={setDraftFrom}
              suggestions={suggestions}
              onPick={(value) => setView({ from: value })}
              className="input mono"
              placeholder="main"
              spellCheck={false}
            />
          </label>
          <button
            type="button"
            className="icon-btn"
            title={t('compare.swap')}
            aria-label={t('compare.swap')}
            onClick={() => {
              setDraftFrom(draftTo);
              setDraftTo(draftFrom);
              setView({ from: draftTo, to: draftFrom });
            }}
          >
            <ArrowLeftRight size={15} />
          </button>
          <label className="compare-rev">
            <span className="faint">{t('compare.to')}</span>
            <Combobox
              value={draftTo}
              onChange={setDraftTo}
              suggestions={suggestions}
              onPick={(value) => setView({ to: value })}
              className="input mono"
              placeholder="develop"
              spellCheck={false}
              autoFocus={!to}
            />
          </label>
          <button type="submit" className="btn small">
            {t('compare.run')}
          </button>
        </form>
        <Segmented<CompareMode>
          value={mode}
          onChange={(m) => setView({ mode: m })}
          options={[
            { value: 'direct', label: t('compare.direct'), title: t('compare.directHint') },
            {
              value: 'merge-base',
              label: t('compare.mergeBase'),
              title: t('compare.mergeBaseHint'),
            },
          ]}
        />
        <button
          type="button"
          className="icon-btn"
          title={t('compare.refresh')}
          aria-label={t('compare.refresh')}
          onClick={() => setReload((n) => n + 1)}
        >
          <RefreshCw size={15} />
        </button>
      </header>

      {data && (
        <div className="compare-summary">
          <span className="ref-pill mono" title={data.from.summary}>
            {data.from.rev} · {shortId(data.from.id)}
          </span>
          <span className="faint">→</span>
          <span className="ref-pill mono" title={data.to.summary}>
            {data.to.rev} · {shortId(data.to.id)}
          </span>
          {data.base && (
            <span className="faint" title={t('compare.baseHint')}>
              {t('compare.base', { id: shortId(data.base) })}
            </span>
          )}
          <span className="grow" />
          <span className="faint">
            {t('compare.ahead', { count: data.ahead, rev: data.to.rev })} ·{' '}
            {t('compare.behind', { count: data.behind, rev: data.to.rev })}
          </span>
          <span className="file-stats">
            <span className="add">+{data.additions}</span>
            <span className="del">−{data.deletions}</span>
          </span>
        </div>
      )}

      {loaded.state === 'idle' ? (
        <Empty icon={<GitCompareArrows size={30} />} title={t('compare.emptyTitle')}>
          {t('compare.emptyBody')}
        </Empty>
      ) : loaded.state === 'loading' ? (
        <div className="compare-loading">
          <Spinner />
        </div>
      ) : loaded.state === 'error' ? (
        <Empty title={t('compare.failed')}>{loaded.message}</Empty>
      ) : !data?.files.length ? (
        <Empty title={t('compare.identicalTitle')}>{t('compare.identicalBody')}</Empty>
      ) : (
        <div className="compare-body">
          <aside className="compare-files" style={{ width: listWidth }}>
            <div className="compare-files-head">
              <input
                type="checkbox"
                checked={allChecked}
                onChange={toggleAll}
                aria-label={t('compare.checkAll')}
                title={t('compare.checkAll')}
              />
              <input
                className="input compare-filter"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={t('compare.filter', { count: data.files.length })}
              />
            </div>
            <CompareFileList
              files={files}
              current={current}
              checked={checked}
              onPick={setCurrent}
              onToggle={toggle}
            />
            <div className={`compare-actions${picked.length ? ' active' : ''}`}>
              <span className="faint">{t('compare.checked', { count: picked.length })}</span>
              <button
                type="button"
                className="btn primary small"
                disabled={!picked.length}
                onClick={extract}
                title={t('compare.extractHint', { rev: data.to.rev })}
              >
                <FileDown size={14} />
                {t('compare.extract')}
              </button>
              <button
                type="button"
                className="btn small"
                disabled={!picked.length}
                onClick={() => copyText(picked.join('\n'), t('compare.pathsCopied'))}
              >
                <ClipboardCopy size={14} />
                {t('compare.copyPaths')}
              </button>
              <button
                type="button"
                className="btn small"
                disabled={!picked.length}
                onClick={() => void copyPatch()}
              >
                <ClipboardCopy size={14} />
                {t('compare.copyPatch')}
              </button>
              <button
                type="button"
                className="btn small"
                disabled={!picked.length}
                onClick={() => void savePatch()}
              >
                <Download size={14} />
                {t('compare.savePatch')}
              </button>
            </div>
          </aside>
          <Splitter panel="compareFiles" edge="end" />
          <div className="compare-diff">
            {currentFile ? (
              <DiffView
                key={`${data.base ?? data.from.id}:${data.to.id}:${currentFile.path}`}
                embedded
                path={path}
                target={{
                  kind: 'range',
                  from: data.base ?? data.from.id,
                  to: data.to.id,
                  path: currentFile.path,
                  oldPath: currentFile.oldPath,
                }}
              />
            ) : (
              <Empty title={t('compare.pickFile')} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Fichiers de la comparaison, virtualisés (des milliers entre deux versions éloignées).
 * Astuce React : `memo` + rappels stables (`setCurrent`, `toggle` à état fonctionnel) ;
 * cocher un fichier ne redessine que les lignes visibles.
 */
const CompareFileList = memo(function CompareFileList({
  files,
  current,
  checked,
  onPick,
  onToggle,
}: {
  files: FileChange[];
  current: string | null;
  checked: ReadonlySet<string>;
  onPick: (file: string) => void;
  onToggle: (file: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: files.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 30,
    overscan: 12,
  });
  return (
    <div className="compare-file-list" ref={scrollRef}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const file = files[item.index];
          const name = file.path.split('/').pop() ?? file.path;
          const dir = file.path.slice(0, file.path.length - name.length);
          return (
            <div
              key={file.path}
              className={`compare-file${file.path === current ? ' active' : ''}`}
              style={{ transform: `translateY(${item.start}px)` }}
              onClick={() => onPick(file.path)}
              title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
            >
              <input
                type="checkbox"
                checked={checked.has(file.path)}
                onClick={(e) => e.stopPropagation()}
                onChange={() => onToggle(file.path)}
                aria-label={file.path}
              />
              <StatusLetter status={file.status} />
              <span className="compare-file-name ellipsis">
                {name}
                {dir && <span className="faint"> {dir}</span>}
              </span>
              <span className="file-stats">
                {file.additions > 0 && <span className="add">+{file.additions}</span>}
                {file.deletions > 0 && <span className="del">−{file.deletions}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
});
