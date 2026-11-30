import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Copy,
  FileClock,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderTree,
  History,
  Link2,
  Search,
  X,
} from 'lucide-react';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import {
  flattenTree,
  parentDirs,
  searchFiles,
  type DirState,
  type TreeRow,
} from '../../lib/explorer';
import { formatBytes, shortId, splitPath } from '../../lib/format';
import { useHighlighter } from '../../lib/highlight/lazy';
import type { Token } from '../../lib/highlight/tokens';
import type { RevFile, TreeFiles } from '../../lib/types';
import { useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { errorText, notify } from '../../store/toasts';
import { Combobox } from '../Select';
import { Empty, Spinner } from '../ui';
import { Code } from './CodeParts';
import { openExplorer } from './explorerMenu';
import { FileIcon } from './FileList';
import { openBlame, openFileHistory } from './historyMenu';

/**
 * Explorateur du dépôt : l'arbre des fichiers d'une révision (HEAD, une branche, un tag ou
 * un commit), lu dossier par dossier, une recherche par nom dans tous ses fichiers, et le
 * contenu du fichier choisi (texte coloré, image, lien, sous-module). Tout vient des objets
 * Git : la copie de travail n'est pas touchée. Vue chargée à la demande (`React.lazy`).
 */

const ROW = 24;
const LINE = 20;

const back = (path: string) => useRepos.getState().setView(path, { kind: 'graph' });

export function ExplorerView({
  path,
  rev,
  file,
}: {
  path: string;
  rev: string | null;
  file: string | null;
}) {
  const t = useT();
  // Dossiers lus et dossiers ouverts ; ceux du fichier demandé sont ouverts d'emblée.
  const [dirs, setDirs] = useState<Map<string, DirState>>(() => new Map());
  const [open, setOpen] = useState<Set<string>>(() => new Set(file ? parentDirs(file) : []));
  const [commit, setCommit] = useState<string | null | undefined>(undefined);
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query.trim());
  const [files, setFiles] = useState<TreeFiles | { error: string } | null>(null);
  const [draftRev, setDraftRev] = useState(rev ?? '');
  const requested = useRef(new Set<string>());

  const refs = useRepos((s) => s.repos[path]?.refs);
  const suggestions = useMemo(() => {
    const list = refs ?? [];
    const names = (kind: string) => list.filter((r) => r.kind === kind).map((r) => r.shorthand);
    return ['HEAD', ...names('local'), ...names('remote'), ...names('tag')];
  }, [refs]);

  // Lecture d'un dossier, une seule fois (le moteur lit l'arbre du commit, pas le disque).
  const loadDir = useCallback(
    (dir: string) => {
      if (requested.current.has(dir)) return;
      requested.current.add(dir);
      backend.treeEntries(path, rev, dir).then(
        (tree) => {
          if (dir === '') setCommit(tree.commit);
          setDirs((d) => new Map(d).set(dir, tree.entries));
        },
        (e: unknown) => {
          if (dir === '') setCommit(null);
          setDirs((d) => new Map(d).set(dir, { error: errorText(e) }));
        },
      );
    },
    [path, rev],
  );

  // Racine et dossiers ouverts : lus à l'affichage.
  useEffect(() => {
    loadDir('');
    for (const dir of open) loadDir(dir);
  }, [open, loadDir]);

  // Liste complète des fichiers : lue seulement quand on cherche.
  useEffect(() => {
    if (!deferredQuery || files) return;
    let alive = true;
    backend.treeFiles(path, rev).then(
      (list) => alive && setFiles(list),
      (e: unknown) => alive && setFiles({ error: errorText(e) }),
    );
    return () => {
      alive = false;
    };
  }, [deferredQuery, files, path, rev]);

  const rows = useMemo(() => flattenTree(dirs, open), [dirs, open]);
  const results = useMemo(
    () =>
      deferredQuery && files && 'files' in files ? searchFiles(files.files, deferredQuery) : [],
    [deferredQuery, files],
  );

  // Astuce React : les gestionnaires passés aux lignes mémoïsées restent les mêmes d'un
  // rendu à l'autre (`useCallback`), sinon `memo` redessinerait toutes les lignes.
  const toggle = useCallback((dir: string) => {
    setOpen((o) => {
      const next = new Set(o);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  }, []);
  const pick = useCallback((f: string) => openExplorer(path, rev, f), [path, rev]);
  const reveal = useCallback(
    (f: string) => {
      setQuery('');
      setOpen((o) => new Set([...o, ...parentDirs(f)]));
      pick(f);
    },
    [pick],
  );

  const changeRev = (value: string) => {
    const next = value.trim();
    // Même fichier, autre révision : il est rouvert s'il y existe encore.
    openExplorer(path, next && next !== 'HEAD' ? next : null, file);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, [role="listbox"]')) return;
      back(path);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [path]);

  return (
    <div className="explorer-view">
      <header className="compare-head explorer-head">
        <button
          type="button"
          className="icon-btn"
          title={t('explorer.back')}
          aria-label={t('explorer.back')}
          onClick={() => back(path)}
        >
          <ArrowLeft size={16} />
        </button>
        <FolderTree size={16} className="compare-head-icon" />
        <span className="explorer-title">{t('explorer.title')}</span>
        <form
          className="explorer-rev"
          onSubmit={(e) => {
            e.preventDefault();
            changeRev(draftRev);
          }}
        >
          <Combobox
            value={draftRev}
            onChange={setDraftRev}
            suggestions={suggestions}
            onPick={changeRev}
            className="input mono"
            placeholder="HEAD"
            spellCheck={false}
            aria-label={t('explorer.revision')}
            title={t('explorer.revisionHint')}
          />
        </form>
        {commit && (
          <span className="badge neutral mono" title={commit}>
            {shortId(commit)}
          </span>
        )}
      </header>
      <div className="explorer-body">
        <aside className="explorer-tree">
          <label className="explorer-search">
            <Search size={14} />
            <input
              className="input"
              value={query}
              placeholder={t('explorer.search')}
              aria-label={t('explorer.search')}
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.preventDefault();
                  setQuery('');
                }
                if (e.key === 'Enter' && results[0]) reveal(results[0]);
              }}
            />
            {query && (
              <button
                type="button"
                className="icon-btn small"
                title={t('explorer.clear')}
                onClick={() => setQuery('')}
              >
                <X size={13} />
              </button>
            )}
          </label>
          {deferredQuery ? (
            <SearchResults files={files} results={results} selected={file} onPick={reveal} />
          ) : commit === null && dirs.get('') !== undefined && !rows.length ? (
            <Empty title={t('explorer.empty')} />
          ) : (
            <TreeList rows={rows} selected={file} onToggle={toggle} onPick={pick} />
          )}
        </aside>
        <section className="explorer-file">
          {file ? (
            <FilePane key={`${rev ?? ''}\u0000${file}`} path={path} rev={rev} file={file} />
          ) : (
            <Empty title={t('explorer.pick')} />
          )}
        </section>
      </div>
    </div>
  );
}

/** Arbre mis à plat et virtualisé (des milliers d'entrées restent fluides). */
function TreeList({
  rows,
  selected,
  onToggle,
  onPick,
}: {
  rows: TreeRow[];
  selected: string | null;
  onToggle: (dir: string) => void;
  onPick: (file: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    overscan: 20,
  });
  // Fichier choisi (recherche, autre vue) : amené à l'écran une fois son dossier lu.
  const selectedIndex = rows.findIndex((r) => r.kind === 'entry' && r.entry.path === selected);
  useEffect(() => {
    if (selectedIndex >= 0) virtualizer.scrollToIndex(selectedIndex, { align: 'auto' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIndex]);
  return (
    <div ref={scrollRef} className="explorer-scroll" role="tree">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return (
            <div
              key={item.key}
              className="explorer-item"
              style={{ transform: `translateY(${item.start}px)` }}
            >
              <TreeLine
                row={row}
                selected={row.kind === 'entry' && row.entry.path === selected}
                onToggle={onToggle}
                onPick={onPick}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Ligne de l'arbre : dossier (ouvrir, fermer), fichier (afficher), attente ou erreur. */
const TreeLine = memo(function TreeLine({
  row,
  selected,
  onToggle,
  onPick,
}: {
  row: TreeRow;
  selected: boolean;
  onToggle: (dir: string) => void;
  onPick: (file: string) => void;
}) {
  const t = useT();
  const indent = { paddingLeft: 8 + row.depth * 14 };
  if (row.kind === 'loading')
    return (
      <div className="explorer-row faint" style={indent}>
        <Spinner size={12} />
      </div>
    );
  if (row.kind === 'error')
    return (
      <div className="explorer-row error-text" style={indent} title={row.message}>
        {t('explorer.loadFailed')}
      </div>
    );
  const { entry } = row;
  const isDir = entry.kind === 'dir';
  return (
    <button
      type="button"
      role="treeitem"
      aria-expanded={isDir ? row.open : undefined}
      aria-selected={selected}
      className={`explorer-row${selected ? ' selected' : ''}`}
      style={indent}
      title={entry.path}
      onClick={() => (isDir ? onToggle(entry.path) : onPick(entry.path))}
    >
      <span className="explorer-chevron">
        {isDir && (row.open ? <ChevronDown size={13} /> : <ChevronRight size={13} />)}
      </span>
      {isDir ? (
        row.open ? (
          <FolderOpen size={14} className="explorer-folder" />
        ) : (
          <Folder size={14} className="explorer-folder" />
        )
      ) : entry.kind === 'submodule' ? (
        <FolderGit2 size={14} className="explorer-folder" />
      ) : entry.kind === 'symlink' ? (
        <Link2 size={14} className="file-icon" />
      ) : (
        <FileIcon path={entry.path} size={14} />
      )}
      <span className="explorer-name">{entry.name}</span>
      {entry.size !== null && entry.kind === 'file' && (
        <span className="explorer-size">{formatBytes(entry.size)}</span>
      )}
    </button>
  );
});

/** Résultats de la recherche par nom : chemin complet, nom en avant. */
function SearchResults({
  files,
  results,
  selected,
  onPick,
}: {
  files: TreeFiles | { error: string } | null;
  results: string[];
  selected: string | null;
  onPick: (file: string) => void;
}) {
  const t = useT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: results.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    overscan: 20,
  });
  if (!files)
    return (
      <div className="explorer-note">
        <Spinner size={12} /> {t('explorer.searching')}
      </div>
    );
  if ('error' in files) return <div className="explorer-note error-text">{files.error}</div>;
  if (!results.length) return <div className="explorer-note">{t('explorer.noMatch')}</div>;
  return (
    <>
      {files.truncated && <div className="explorer-note">{t('explorer.truncated')}</div>}
      <div ref={scrollRef} className="explorer-scroll" role="listbox">
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((item) => {
            const f = results[item.index];
            const { dir, file: name } = splitPath(f);
            return (
              <div
                key={f}
                className="explorer-item"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={f === selected}
                  className={`explorer-row${f === selected ? ' selected' : ''}`}
                  title={f}
                  onClick={() => onPick(f)}
                >
                  <FileIcon path={f} size={14} />
                  <span className="explorer-name">{name}</span>
                  <span className="explorer-dir">{dir}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}

/** Contenu d'un fichier de la révision : texte coloré, aperçu, lien ou sous-module. */
function FilePane({ path, rev, file }: { path: string; rev: string | null; file: string }) {
  const t = useT();
  const [data, setData] = useState<RevFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    backend.fileAt(path, rev, file).then(
      (f) => alive && setData(f),
      (e: unknown) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
  }, [path, rev, file]);

  const { dir, file: name } = splitPath(file);
  const copyPath = () => {
    void navigator.clipboard.writeText(file);
    notify.flash(t('explorer.copied'));
  };

  return (
    <div className="explorer-pane">
      <div className="diff-header">
        <FileIcon path={file} size={15} />
        <div className="diff-title">
          <span className="file-name">{name}</span>
          <span className="file-dir">{dir}</span>
        </div>
        {data && data.kind === 'file' && (
          <span className="faint explorer-meta">
            {data.lines.length > 0 && `${t('explorer.lines', { count: data.lines.length })} · `}
            {formatBytes(data.size)}
          </span>
        )}
        <span className="grow" />
        <button
          type="button"
          className="icon-btn"
          title={t('explorer.copyPath')}
          aria-label={t('explorer.copyPath')}
          onClick={copyPath}
        >
          <Copy size={15} />
        </button>
        {data?.kind === 'file' && (
          <>
            <button
              type="button"
              className="icon-btn"
              title={t('explorer.blame')}
              aria-label={t('explorer.blame')}
              onClick={() => openBlame(path, file, data.commit)}
            >
              <FileClock size={15} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title={t('explorer.history')}
              aria-label={t('explorer.history')}
              onClick={() => openFileHistory(path, file)}
            >
              <History size={15} />
            </button>
          </>
        )}
      </div>
      {error ? (
        <Empty title={error} />
      ) : !data ? (
        <div className="explorer-note">
          <Spinner />
        </div>
      ) : data.kind === 'submodule' ? (
        <Empty title={t('explorer.submodule', { sha: shortId(data.target ?? '') })} />
      ) : data.kind === 'symlink' ? (
        <Empty title={t('explorer.symlink', { target: data.target ?? '' })} />
      ) : data.media?.data && data.media.mime ? (
        <MediaPreview mime={data.media.mime} data={data.media.data} name={name} />
      ) : data.binary ? (
        <Empty title={t('explorer.binary')} />
      ) : data.tooLarge ? (
        <Empty title={t('explorer.tooLarge')} />
      ) : (
        <TextLines file={file} lines={data.lines} />
      )}
    </div>
  );
}

function MediaPreview({ mime, data, name }: { mime: string; data: string; name: string }) {
  const src = `data:${mime};base64,${data}`;
  return (
    <div className="explorer-media">
      {mime.startsWith('video/') ? <video src={src} controls /> : <img src={src} alt={name} />}
    </div>
  );
}

/** Texte du fichier, numéros de ligne et coloration, virtualisé (fichiers longs). */
function TextLines({ file, lines }: { file: string; lines: string[] }) {
  const syntaxHighlight = useSettings((s) => s.syntaxHighlight);
  const highlighter = useHighlighter(syntaxHighlight);
  const tokens = useMemo(
    () => (highlighter ? highlighter.highlightLines(lines, highlighter.languageOf(file)) : null),
    [highlighter, lines, file],
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => LINE,
    overscan: 30,
  });
  return (
    <div ref={scrollRef} className="blame-scroll explorer-code">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative', minWidth: '100%' }}>
        {virtualizer.getVirtualItems().map((item) => (
          <div
            key={item.key}
            className="blame-item"
            style={{ transform: `translateY(${item.start}px)` }}
          >
            <CodeLine index={item.index} text={lines[item.index]} tokens={tokens?.[item.index]} />
          </div>
        ))}
      </div>
    </div>
  );
}

const CodeLine = memo(function CodeLine({
  index,
  text,
  tokens,
}: {
  index: number;
  text: string;
  tokens?: Token[];
}) {
  return (
    <div className="blame-line explorer-line">
      <span className="ln">{index + 1}</span>
      <Code tokens={tokens} fallback={text} eol={false} />
    </div>
  );
});
