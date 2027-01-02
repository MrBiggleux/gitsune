import { maxColumns } from '../../lib/diffWidth';
import { useVirtualizer } from '@tanstack/react-virtual';
import { openInSystem } from '../../lib/open';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  Columns2,
  Copy,
  FileClock,
  FileText,
  FileWarning,
  FoldVertical,
  History,
  Minus,
  Plus,
  Rows3,
  Search,
  UnfoldVertical,
  Undo2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { splitPath } from '../../lib/format';
import { useHighlighter } from '../../lib/highlight/lazy';
import { revealWhitespace, type Token } from '../../lib/highlight/tokens';
import { Code, Toggle } from './CodeParts';
import {
  WHOLE_FILE_CONTEXT,
  type DiffLine,
  type DiffOptions,
  type DiffTarget,
  type FileDiff,
  type Hunk,
  type LineRef,
} from '../../lib/types';
import { useFileVersion } from '../../store/fileChanges';
import { useRepoField, useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { attempt, errorText, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { openMenu, type MenuItem } from '../Menu';
import { Empty, Segmented, Spinner } from '../ui';
import { buildFileTree, type TreeNode } from '../../lib/fileTree';
import { formatShortcut, shortcutText } from '../../lib/shortcuts';
import { FileIcon, StatusLetter } from './FileList';
import { isMedia, MediaDiff } from './MediaDiff';
import { DiffSearchBar } from './DiffSearch';
import { DiffToggles } from './DiffToggles';
import { openBlame, openFileHistory } from './historyMenu';
import { useDiffSearch } from '../../hooks/useDiffSearch';
import { useSecurityMarks } from '../../hooks/useSecurityMarks';
import type { Problem } from '../../lib/security';
import { SecurityMark } from './SecurityMark';
import { pairDiffLines } from '../../lib/diffPairs';
import { lineText, type Mark, type Match } from '../../lib/diffSearch';

/** Lignes de contexte proposées par les boutons − / +. */
const CONTEXT_STEPS = [0, 1, 3, 5, 10, 25, 50];

/** Aucune ligne choisie (référence stable). */
const NO_LINES: ReadonlySet<DiffLine> = new Set();

/** Gestionnaires de la marge d'une ligne modifiable (choix des lignes à indexer). */
type GutterProps = {
  onMouseDown?: (e: React.MouseEvent) => void;
  onMouseEnter?: (e: React.MouseEvent) => void;
  title?: string;
};

/** Élément affiché (une ligne de la liste virtualisée). */
type Item =
  | { kind: 'hunk'; hunk: number; header: string }
  | { kind: 'line'; hunk: number; line: DiffLine }
  | { kind: 'pair'; hunk: number; left: DiffLine | null; right: DiffLine | null };

/** Côte à côte : chaque bloc de suppressions aligné avec les ajouts qui le suivent. */
const pairLines = (lines: DiffLine[], hunk: number): Item[] =>
  pairDiffLines(lines).map((pair) => ({ kind: 'pair', hunk, ...pair }));

/** Texte d'un bloc au format patch (pour le presse-papiers). */
const hunkPatch = (hunk: Hunk) =>
  [
    hunk.header,
    ...hunk.lines.map((l) => `${l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' '}${l.text}`),
  ].join('\n');

const copy = (text: string, done: string) => {
  void navigator.clipboard.writeText(text);
  notify.info(done);
};

/**
 * Différences d'un fichier : unifiées ou côte à côte, coloration syntaxique, symboles
 * invisibles, lignes de contexte réglables ou fichier entier, espaces ignorés, et
 * indexation bloc par bloc (avec les mêmes options, pour que le bloc corresponde).
 */
export function DiffView({
  path,
  target,
  embedded = false,
  below = false,
}: {
  path: string;
  target: DiffTarget;
  /** Dans une autre vue (historique d'un fichier) : ni retour, ni autres fichiers. */
  embedded?: boolean;
  /** Dans le panneau des détails en bas : le bouton de retour ferme le diff (graphe au-dessus). */
  below?: boolean;
}) {
  const t = useT();
  // Un sélecteur par réglage : changer un autre réglage (thème, langue…) ne redessine pas
  // le diff (astuce React : `useSettings()` sans sélecteur s'abonne à tout le store).
  const mode = useSettings((s) => s.diffMode);
  const diffContext = useSettings((s) => s.diffContext);
  const diffWholeFile = useSettings((s) => s.diffWholeFile);
  const ignoreWhitespace = useSettings((s) => s.ignoreWhitespace);
  const showWhitespace = useSettings((s) => s.showWhitespace);
  const wrap = useSettings((s) => s.diffWrap);
  const syntaxHighlight = useSettings((s) => s.syntaxHighlight);
  const set = useSettings((s) => s.set);
  const [diff, setDiff] = useState<FileDiff | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Les modifications du dépôt (indexation d'un bloc…) rechargent le diff de la copie de
  // travail ; celui d'un commit ne change jamais (pas de relecture à chaque enregistrement).
  const liveStatus = useRepoField(path, 'status');
  const status = target.kind === 'workdir' ? liveStatus : null;
  // Fichier modifié ailleurs (éditeur) sans que la liste des modifications change : la
  // surveillance le signale, le diff est relu (voir store/fileChanges.ts).
  const fileVersion = useFileVersion(path, target.kind === 'workdir' ? target.path : null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(target);
  // Relecture après une action faite ici (bloc ou lignes) : le statut du dépôt peut rester
  // identique (même liste de fichiers), le diff, lui, a changé.
  const [reloads, setReloads] = useState(0);
  const reload = async () => {
    // Bloc ou lignes indexés : seul l'état a changé, pas les références.
    await useRepos.getState().refreshStatus(path);
    setReloads((n) => n + 1);
  };

  const options: DiffOptions = useMemo(
    () => ({ contextLines: diffWholeFile ? WHOLE_FILE_CONTEXT : diffContext, ignoreWhitespace }),
    [diffWholeFile, diffContext, ignoreWhitespace],
  );

  useEffect(() => {
    let alive = true;
    backend.diff(path, target, options).then(
      (d) => alive && (setDiff(d), setError(null)),
      (e) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
    // `key` résume `target` (objet recréé à chaque rendu).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, key, status, fileVersion, options, reloads]);

  // Jetons colorés de chaque ligne, calculés une fois par diff (astuce React : une Map
  // indexée par l'objet ligne évite de recalculer pendant le défilement).
  // Prism arrive à la demande : texte brut le temps du chargement (quelques ms).
  const highlighter = useHighlighter(syntaxHighlight);
  // Alertes de sécurité déjà lues (vue Sécurité) sur ce fichier, par ligne (version nouvelle).
  const securityMarks = useSecurityMarks(path, target.path);
  const tokens = useMemo(() => {
    const map = new Map<DiffLine, Token[]>();
    if (!diff) return map;
    const language = highlighter?.languageOf(diff.path) ?? null;
    // Diff énorme : les premiers blocs sont colorés, la suite reste en texte brut.
    const budget = highlighter?.highlightBudget();
    for (const hunk of diff.hunks) {
      const lines = highlighter
        ? highlighter.highlightHunk(hunk, budget?.allows(hunk) ? language : null)
        : hunk.lines.map((l) => [{ text: l.text, cls: '' }]);
      hunk.lines.forEach((line, i) =>
        map.set(line, showWhitespace ? revealWhitespace(lines[i]) : lines[i]),
      );
    }
    return map;
  }, [diff, highlighter, showWhitespace]);

  // Sans retour à la ligne : largeur de la plus longue ligne, donnée à toutes (CSS `--cols`).
  const columns = useMemo(
    () => maxColumns(diff?.hunks.flatMap((hunk) => hunk.lines.map((l) => l.text)) ?? []),
    [diff],
  );

  const items = useMemo<Item[]>(() => {
    if (!diff) return [];
    return diff.hunks.flatMap((hunk, index) => [
      { kind: 'hunk' as const, hunk: index, header: hunk.header },
      ...(mode === 'split'
        ? pairLines(hunk.lines, index)
        : hunk.lines.map((line) => ({ kind: 'line' as const, hunk: index, line }))),
    ]);
  }, [diff, mode]);

  // Choix de lignes (copie de travail) : clic dans la marge, Maj+clic pour une plage,
  // glisser pour en prendre plusieurs. Les lignes sont repérées par leur objet, valable
  // pour ce diff-là seulement (astuce React : la sélection garde le diff auquel elle se
  // rapporte ; un nouveau diff, après une indexation, la vide sans effet ni rendu de plus).
  const selectable =
    target.kind === 'workdir' &&
    !!diff &&
    !diff.binary &&
    !diff.tooLarge &&
    diff.status !== 'deleted';
  const lineRefs = useMemo(() => {
    const refs = new Map<DiffLine, LineRef & { order: number }>();
    const order: DiffLine[] = [];
    diff?.hunks.forEach((hunk, h) =>
      hunk.lines.forEach((line, l) => {
        if (line.kind !== 'add' && line.kind !== 'del') return;
        refs.set(line, { hunk: h, line: l, order: order.length });
        order.push(line);
      }),
    );
    return { refs, order };
  }, [diff]);
  const [selection, setSelection] = useState<{
    diff: FileDiff | null;
    lines: ReadonlySet<DiffLine>;
  }>({ diff: null, lines: NO_LINES });
  const selected = selectable && selection.diff === diff ? selection.lines : NO_LINES;
  const anchorRef = useRef<DiffLine | null>(null);
  const dragRef = useRef<boolean | null>(null);
  const select = (update: (lines: Set<DiffLine>) => void) => {
    const next = new Set(selected);
    update(next);
    setSelection({ diff, lines: next });
  };
  const clearSelection = () => setSelection({ diff: null, lines: NO_LINES });
  useEffect(() => {
    const stop = () => (dragRef.current = null);
    window.addEventListener('mouseup', stop);
    return () => window.removeEventListener('mouseup', stop);
  }, []);
  const gutter = (line: DiffLine | null): GutterProps => {
    if (!selectable || !line || !lineRefs.refs.has(line)) return {};
    return {
      title: t('repo.diff.lines.pickHint'),
      onMouseDown: (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const anchor = anchorRef.current;
        if (e.shiftKey && anchor && lineRefs.refs.has(anchor)) {
          const a = lineRefs.refs.get(anchor)!.order;
          const b = lineRefs.refs.get(line)!.order;
          const range = lineRefs.order.slice(Math.min(a, b), Math.max(a, b) + 1);
          select((lines) => range.forEach((l) => lines.add(l)));
          return;
        }
        const on = !selected.has(line);
        anchorRef.current = line;
        dragRef.current = on;
        select((lines) => (on ? lines.add(line) : lines.delete(line)));
      },
      onMouseEnter: (e) => {
        const on = dragRef.current;
        if (on === null || !(e.buttons & 1) || selected.has(line) === on) return;
        select((lines) => (on ? lines.add(line) : lines.delete(line)));
      },
    };
  };
  const linesAction = (action: 'stage' | 'unstage' | 'discard', only?: DiffLine) => {
    const picked = (only ? [only] : [...selected])
      .map((l) => lineRefs.refs.get(l))
      .filter((r) => r !== undefined)
      .sort((a, b) => a.order - b.order)
      .map(({ hunk, line }) => ({ hunk, line }));
    if (!picked.length) return;
    const run = async () => {
      const ok = await attempt(
        t(action === 'discard' ? 'repo.diff.discardFailed' : 'repo.diff.stageFailed'),
        () =>
          (action === 'discard'
            ? backend.discardLines(path, target.path, picked, options)
            : backend.stageLines(path, target.path, action === 'unstage', picked, options)
          ).then(() => true),
      );
      if (ok) clearSelection();
      await reload();
    };
    if (action !== 'discard') return void run();
    confirm({
      title: t('repo.diff.lines.discardTitle', { count: picked.length }),
      message: t('repo.diff.lines.discardMessage'),
      confirm: t('repo.diff.discard'),
      danger: true,
      onConfirm: run,
    });
  };

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i].kind === 'hunk' ? 34 : 20),
    overscan: 30,
  });

  // Recherche (Ctrl+F) dans toutes les lignes, pas seulement celles affichées : chaque
  // ligne une fois (côte à côte, une ligne de contexte est des deux côtés), et sa position
  // dans la liste pour y défiler.
  const viewRef = useRef<HTMLDivElement>(null);
  const { searchLines, itemOf } = useMemo(() => {
    const at = new Map<DiffLine, number>();
    items.forEach((item, i) => {
      if (item.kind === 'line') at.set(item.line, i);
      else if (item.kind === 'pair') {
        if (item.left && !at.has(item.left)) at.set(item.left, i);
        if (item.right && !at.has(item.right)) at.set(item.right, i);
      }
    });
    return { searchLines: [...at.keys()], itemOf: at };
  }, [items]);
  const search = useDiffSearch(
    searchLines,
    lineText,
    (match: Match<DiffLine>) => {
      const index = itemOf.get(match.line);
      if (index !== undefined) virtualizer.scrollToIndex(index, { align: 'center' });
    },
    viewRef,
  );

  const close = () => useRepos.getState().setView(path, { kind: 'graph' });

  // Navigation entre les changements : début de chaque suite de lignes ajoutées/supprimées.
  const changes = useMemo(() => {
    const starts: number[] = [];
    const changed = (item: Item) =>
      item.kind === 'line'
        ? item.line.kind === 'add' || item.line.kind === 'del'
        : item.kind === 'pair' &&
          (item.left?.kind === 'add' ||
            item.left?.kind === 'del' ||
            item.right?.kind === 'add' ||
            item.right?.kind === 'del');
    items.forEach((item, i) => {
      if (changed(item) && (i === 0 || !changed(items[i - 1]))) starts.push(i);
    });
    return starts;
  }, [items]);
  // Changement courant, valable pour ces lignes-là (astuce React : plutôt qu'un effet qui
  // remet l'état à zéro, on mémorise la liste à laquelle il se rapporte).
  const [nav, setNav] = useState<{ items: Item[]; index: number }>({ items: [], index: -1 });
  const change = nav.items === items ? nav.index : -1;
  const setChange = (index: number) => setNav({ items, index });
  const goToChange = (step: 1 | -1) => {
    if (!changes.length) return;
    const next =
      change < 0
        ? step > 0
          ? 0
          : changes.length - 1
        : (change + step + changes.length) % changes.length;
    setChange(next);
    virtualizer.scrollToIndex(changes[next], { align: 'center' });
  };

  // Navigation entre les fichiers de la même liste (commit, staged ou unstaged), dans
  // l'ordre affiché (liste ou arborescence).
  const detail = useRepoField(path, 'detail');
  const fileView = useSettings((s) => s.fileView);
  const fileIcons = useSettings((s) => s.fileIcons);
  const siblings = useMemo(() => {
    // Comparaison : la vue qui l'affiche a sa propre liste de fichiers.
    const files =
      target.kind === 'range'
        ? []
        : target.kind === 'commit'
          ? detail?.id === target.id
            ? detail.files
            : []
          : target.staged
            ? (liveStatus?.staged ?? [])
            : (liveStatus?.unstaged ?? []);
    if (fileView === 'list') return files.map((f) => f.path);
    const leaves = (nodes: TreeNode[]): string[] =>
      nodes.flatMap((n) => (n.kind === 'file' ? [n.file.path] : leaves(n.children)));
    return leaves(buildFileTree(files));
  }, [detail, liveStatus, target, fileView]);
  const fileIndex = siblings.indexOf(target.path);
  const goToFile = (step: 1 | -1) => {
    const next = siblings[fileIndex + step];
    if (!next) return;
    useRepos.getState().setView(path, {
      kind: 'diff',
      target: target.kind === 'commit' ? { ...target, path: next } : { ...target, path: next },
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Échap : vide d'abord le choix de lignes, puis ferme la recherche, puis le diff.
      if (e.key === 'Escape')
        return selected.size
          ? clearSelection()
          : search.open
            ? search.close()
            : embedded
              ? undefined
              : close();
      const typing = (e.target as Element | null)?.closest?.('input, textarea, select');
      if (!e.altKey || typing) return;
      const moves: Record<string, () => void> = {
        ArrowDown: () => (e.shiftKey ? goToFile(1) : goToChange(1)),
        ArrowUp: () => (e.shiftKey ? goToFile(-1) : goToChange(-1)),
      };
      const move = moves[e.key];
      if (!move) return;
      e.preventDefault();
      move();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const workdir = target.kind === 'workdir' ? target : null;
  const { dir, file } = splitPath(target.path);
  const stepIndex = CONTEXT_STEPS.findIndex((n) => n >= diffContext);
  const changeContext = (step: 1 | -1) => {
    const index = Math.max(
      0,
      Math.min(CONTEXT_STEPS.length - 1, (stepIndex < 0 ? 2 : stepIndex) + step),
    );
    set({ diffContext: CONTEXT_STEPS[index], diffWholeFile: false });
  };

  const hunkAction = (hunk: number, action: 'stage' | 'unstage' | 'discard') => {
    if (action === 'discard') {
      confirm({
        title: t('repo.diff.discardHunkTitle'),
        message: t('repo.diff.discardHunkMessage'),
        confirm: t('repo.diff.discard'),
        danger: true,
        onConfirm: async () => {
          await attempt(t('repo.diff.discardFailed'), () =>
            backend.discardHunk(path, target.path, hunk, options),
          );
          await reload();
        },
      });
      return;
    }
    void attempt(t('repo.diff.stageFailed'), () =>
      backend.stageHunk(path, target.path, hunk, action === 'unstage', options),
    ).then(reload);
  };

  /** Menu d'un bloc ou d'une ligne : indexation, copie. */
  const hunkMenu = (e: React.MouseEvent, hunkIndex: number, line?: DiffLine | null) => {
    const hunk = diff?.hunks[hunkIndex];
    if (!hunk) return;
    const canStage = !!workdir;
    // Lignes : la sélection si la ligne en fait partie, sinon la ligne seule.
    const lineTarget = line && lineRefs.refs.has(line) && selectable ? line : null;
    const many = lineTarget && selected.has(lineTarget) && selected.size > 1;
    const only = many ? undefined : (lineTarget ?? undefined);
    const count = many ? selected.size : 1;
    openMenu(e, [
      lineTarget &&
        !workdir?.staged && {
          label: t('repo.diff.lines.stage', { count }),
          icon: <Plus size={15} />,
          onClick: () => linesAction('stage', only),
        },
      lineTarget &&
        workdir?.staged && {
          label: t('repo.diff.lines.unstage', { count }),
          icon: <Minus size={15} />,
          onClick: () => linesAction('unstage', only),
        },
      lineTarget &&
        !workdir?.staged && {
          label: t('repo.diff.lines.discard', { count }),
          icon: <Undo2 size={15} />,
          danger: true,
          onClick: () => linesAction('discard', only),
        },
      lineTarget && '-',
      canStage &&
        !workdir.staged && {
          label: t('repo.diff.stageHunk'),
          icon: <Plus size={15} />,
          onClick: () => hunkAction(hunkIndex, 'stage'),
        },
      canStage &&
        workdir.staged && {
          label: t('repo.diff.unstageHunk'),
          icon: <Minus size={15} />,
          onClick: () => hunkAction(hunkIndex, 'unstage'),
        },
      canStage &&
        !workdir.staged && {
          label: t('repo.diff.discard'),
          icon: <Undo2 size={15} />,
          danger: true,
          onClick: () => hunkAction(hunkIndex, 'discard'),
        },
      canStage && '-',
      line && {
        label: t('repo.diff.copyLine'),
        icon: <Copy size={15} />,
        onClick: () => copy(line.text, t('repo.diff.copied')),
      },
      {
        label: t('repo.diff.copyHunk'),
        icon: <Copy size={15} />,
        onClick: () => copy(hunkPatch(hunk), t('repo.diff.copied')),
      },
      {
        label: t('repo.menus.copyPath'),
        onClick: () => copy(target.path, t('repo.menus.copied')),
      },
      workdir && {
        label: t('repo.menus.openFile'),
        icon: <FileText size={15} />,
        onClick: () => void openInSystem(`${path}/${target.path}`),
      },
    ] as MenuItem[]);
  };

  return (
    <div className="diff" ref={viewRef}>
      <div className="diff-header">
        {!embedded && (
          <button
            type="button"
            className="icon-btn"
            title={t(below ? 'repo.diff.closeBelow' : 'repo.diff.back')}
            onClick={close}
          >
            {below ? <X size={17} /> : <ArrowLeft size={17} />}
          </button>
        )}
        {diff && <StatusLetter status={diff.status} />}
        {fileIcons && <FileIcon path={target.path} size={15} />}
        <div className="diff-title">
          <span className="file-name">{file}</span>
          <span className="file-dir">
            {diff?.oldPath && diff.oldPath !== diff.path ? `${diff.oldPath} → ` : dir}
          </span>
        </div>
        {workdir && (
          <span className={`badge ${workdir.staged ? 'ok' : 'warn'}`}>
            {t(workdir.staged ? 'repo.diff.staged' : 'repo.diff.unstaged')}
          </span>
        )}
        <span className="grow" />
        <div className="diff-nav">
          {changes.length > 0 && (
            <>
              <button
                type="button"
                className="btn small ghost diff-nav-btn"
                disabled={!changes.length}
                aria-label={t('repo.diff.nav.prevChange')}
                data-tip={`${t('repo.diff.nav.prevChange')} (${formatShortcut({ alt: true, key: '↑' }, t)})`}
                onClick={() => goToChange(-1)}
              >
                <ChevronUp size={15} className="diff-nav-icon" />
                <span className="diff-nav-label">{t('repo.diff.nav.prevChange')}</span>
              </button>
              <span className="diff-nav-count">
                {changes.length
                  ? t('repo.diff.nav.position', {
                      current: change < 0 ? '–' : change + 1,
                      total: changes.length,
                    })
                  : '0'}
              </span>
              <button
                type="button"
                className="btn small ghost diff-nav-btn"
                disabled={!changes.length}
                aria-label={t('repo.diff.nav.nextChange')}
                data-tip={`${t('repo.diff.nav.nextChange')} (${formatShortcut({ alt: true, key: '↓' }, t)})`}
                onClick={() => goToChange(1)}
              >
                <ChevronDown size={15} className="diff-nav-icon" />
                <span className="diff-nav-label">{t('repo.diff.nav.nextChange')}</span>
              </button>
            </>
          )}
          {!embedded && siblings.length > 1 && (
            <>
              {changes.length > 0 && <span className="diff-nav-sep" />}
              <button
                type="button"
                className="btn small ghost diff-nav-btn"
                disabled={fileIndex <= 0}
                aria-label={t('repo.diff.nav.prevFile')}
                data-tip={`${t('repo.diff.nav.prevFile')} (${formatShortcut({ alt: true, shift: true, key: '↑' }, t)})`}
                onClick={() => goToFile(-1)}
              >
                <ChevronsUp size={15} className="diff-nav-icon" />
                <span className="diff-nav-label">{t('repo.diff.nav.prevFile')}</span>
              </button>
              <span className="diff-nav-count">
                {t('repo.diff.nav.position', { current: fileIndex + 1, total: siblings.length })}
              </span>
              <button
                type="button"
                className="btn small ghost diff-nav-btn"
                disabled={fileIndex < 0 || fileIndex >= siblings.length - 1}
                aria-label={t('repo.diff.nav.nextFile')}
                data-tip={`${t('repo.diff.nav.nextFile')} (${formatShortcut({ alt: true, shift: true, key: '↓' }, t)})`}
                onClick={() => goToFile(1)}
              >
                <ChevronsDown size={15} className="diff-nav-icon" />
                <span className="diff-nav-label">{t('repo.diff.nav.nextFile')}</span>
              </button>
            </>
          )}
        </div>
        {diff?.status !== 'deleted' && (
          <button
            type="button"
            className="icon-btn"
            title={t('repo.history.blame')}
            onClick={() =>
              openBlame(path, target.path, target.kind === 'commit' ? target.id : null)
            }
          >
            <FileClock size={16} />
          </button>
        )}
        {!embedded && (
          <button
            type="button"
            className="icon-btn"
            title={t('repo.history.fileHistory')}
            onClick={() => openFileHistory(path, target.path)}
          >
            <History size={16} />
          </button>
        )}
        {workdir &&
          (workdir.staged ? (
            <button
              type="button"
              className="btn small"
              onClick={() => void git.unstage(path, [target.path]).then(close)}
            >
              <Minus size={14} /> {t('repo.diff.unstageFile')}
            </button>
          ) : (
            <button
              type="button"
              className="btn small"
              onClick={() => void git.stage(path, [target.path]).then(close)}
            >
              <Plus size={14} /> {t('repo.diff.stageFile')}
            </button>
          ))}
      </div>

      {!diff?.binary && (
        <div className="diff-options">
          <Segmented<'unified' | 'split'>
            value={mode}
            onChange={(m) => set({ diffMode: m })}
            options={[
              {
                value: 'unified',
                label: (
                  <>
                    <Rows3 size={14} />
                    <span className="opt-label">{t('repo.diff.unified')}</span>
                  </>
                ),
                title: t('repo.diff.unified'),
              },
              {
                value: 'split',
                label: (
                  <>
                    <Columns2 size={14} />
                    <span className="opt-label">{t('repo.diff.split')}</span>
                  </>
                ),
                title: t('repo.diff.split'),
              },
            ]}
          />
          <span className="diff-options-sep" />
          <div className="context-stepper" title={t('repo.diff.context', { count: diffContext })}>
            <button
              type="button"
              className="icon-btn small"
              title={t('repo.diff.lessContext')}
              disabled={diffWholeFile || diffContext <= CONTEXT_STEPS[0]}
              onClick={() => changeContext(-1)}
            >
              <FoldVertical size={14} />
            </button>
            <span className={`context-count${diffWholeFile ? ' off' : ''}`}>{diffContext}</span>
            <button
              type="button"
              className="icon-btn small"
              title={t('repo.diff.moreContext')}
              disabled={diffWholeFile || diffContext >= CONTEXT_STEPS[CONTEXT_STEPS.length - 1]}
              onClick={() => changeContext(1)}
            >
              <UnfoldVertical size={14} />
            </button>
          </div>
          <Toggle
            on={diffWholeFile}
            onChange={(v) => set({ diffWholeFile: v })}
            icon={<FileText size={14} />}
            label={t('repo.diff.wholeFile')}
          />
          <span className="diff-options-sep" />
          <DiffToggles />
          <span className="grow" />
          <Toggle
            on={search.open}
            onChange={(v) => (v ? search.show() : search.close())}
            icon={<Search size={14} />}
            label={t('repo.diff.search.title')}
            tip={`${t('repo.diff.search.title')} (${shortcutText('find', t)})`}
            iconOnly
          />
        </div>
      )}
      <DiffSearchBar search={search} />

      {error ? (
        <Empty icon={<FileWarning size={36} />} title={t('repo.diff.unavailable')}>
          {error}
        </Empty>
      ) : !diff ? (
        <div className="details-loading">
          <Spinner />
        </div>
      ) : (diff.binary || diff.tooLarge) && isMedia(diff.path) ? (
        <MediaDiff path={path} target={target} watch={status} version={fileVersion} />
      ) : diff.binary ? (
        <Empty icon={<FileWarning size={36} />} title={t('repo.diff.binaryTitle')}>
          {t('repo.diff.binaryBody')}
        </Empty>
      ) : diff.tooLarge ? (
        <Empty icon={<FileWarning size={36} />} title={t('repo.diff.tooLargeTitle')}>
          {t('repo.diff.tooLargeBody')}
        </Empty>
      ) : !diff.hunks.length ? (
        <Empty title={t('repo.diff.noContentTitle')}>{t('repo.diff.noContentBody')}</Empty>
      ) : (
        <div className={`diff-scroll ${mode}${wrap ? ' wrap' : ''}`} ref={scrollRef}>
          <div
            style={
              {
                height: virtualizer.getTotalSize(),
                position: 'relative',
                '--cols': columns,
              } as React.CSSProperties
            }
          >
            {virtualizer.getVirtualItems().map((v) => {
              const item = items[v.index];
              return (
                <div
                  key={v.key}
                  data-index={v.index}
                  ref={virtualizer.measureElement}
                  className={`diff-item${change >= 0 && v.index === changes[change] ? ' current-change' : ''}`}
                  style={{ transform: `translateY(${v.start}px)` }}
                  onContextMenu={(e) =>
                    hunkMenu(
                      e,
                      item.hunk,
                      item.kind === 'line'
                        ? item.line
                        : item.kind === 'pair'
                          ? (item.right ?? item.left)
                          : null,
                    )
                  }
                >
                  {item.kind === 'hunk' ? (
                    <div className="diff-hunk">
                      <span className="mono">{item.header}</span>
                      <span className="grow" />
                      {workdir && !workdir.staged && (
                        <>
                          <button
                            type="button"
                            className="btn small ghost"
                            onClick={() => hunkAction(item.hunk, 'discard')}
                          >
                            <Undo2 size={13} /> {t('repo.diff.discard')}
                          </button>
                          <button
                            type="button"
                            className="btn small"
                            onClick={() => hunkAction(item.hunk, 'stage')}
                          >
                            <Plus size={13} /> {t('repo.diff.stageHunk')}
                          </button>
                        </>
                      )}
                      {workdir?.staged && (
                        <button
                          type="button"
                          className="btn small"
                          onClick={() => hunkAction(item.hunk, 'unstage')}
                        >
                          <Minus size={13} /> {t('repo.diff.unstageHunk')}
                        </button>
                      )}
                    </div>
                  ) : item.kind === 'line' ? (
                    <div
                      className={`diff-line ${item.line.kind}${selected.has(item.line) ? ' selected' : ''}`}
                    >
                      {item.line.newNo !== null && securityMarks.has(item.line.newNo) && (
                        <SecurityMark path={path} problems={securityMarks.get(item.line.newNo)!} />
                      )}
                      <span className="diff-gutter" {...gutter(item.line)}>
                        <span className="ln">{item.line.oldNo ?? ''}</span>
                        <span className="ln">{item.line.newNo ?? ''}</span>
                        <span className="sign">
                          {item.line.kind === 'add' ? '+' : item.line.kind === 'del' ? '−' : ' '}
                        </span>
                      </span>
                      <Code
                        tokens={tokens.get(item.line)}
                        fallback={item.line.text}
                        eol={showWhitespace}
                        marks={search.marks.get(item.line)}
                        current={search.currentMarkOf(item.line)}
                      />
                    </div>
                  ) : (
                    <div className="diff-pair">
                      <Half
                        line={item.left}
                        side="old"
                        selected={!!item.left && selected.has(item.left)}
                        gutter={gutter(item.left)}
                        tokens={item.left ? tokens.get(item.left) : undefined}
                        eol={showWhitespace}
                        marks={item.left ? search.marks.get(item.left) : undefined}
                        current={item.left ? search.currentMarkOf(item.left) : null}
                      />
                      <Half
                        line={item.right}
                        side="new"
                        selected={!!item.right && selected.has(item.right)}
                        gutter={gutter(item.right)}
                        path={path}
                        security={
                          item.right?.newNo != null
                            ? securityMarks.get(item.right.newNo)
                            : undefined
                        }
                        tokens={item.right ? tokens.get(item.right) : undefined}
                        eol={showWhitespace}
                        marks={item.right ? search.marks.get(item.right) : undefined}
                        current={item.right ? search.currentMarkOf(item.right) : null}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <AnimatePresence>
        {selected.size > 0 && workdir && (
          <motion.div
            className="diff-selection-bar"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <span className="diff-selection-count">
              {t('repo.diff.lines.selected', { count: selected.size })}
            </span>
            {workdir.staged ? (
              <button
                type="button"
                className="btn small primary"
                onClick={() => linesAction('unstage')}
              >
                <Minus size={13} /> {t('repo.diff.lines.unstage', { count: selected.size })}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn small ghost"
                  onClick={() => linesAction('discard')}
                >
                  <Undo2 size={13} /> {t('repo.diff.lines.discard', { count: selected.size })}
                </button>
                <button
                  type="button"
                  className="btn small primary"
                  onClick={() => linesAction('stage')}
                >
                  <Plus size={13} /> {t('repo.diff.lines.stage', { count: selected.size })}
                </button>
              </>
            )}
            <button
              type="button"
              className="icon-btn small"
              title={t('repo.diff.lines.clear')}
              onClick={clearSelection}
            >
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Bouton bascule de la barre d'options : icône et libellé (masqué si la place manque), ou
 * icône seule (`iconOnly`) avec une infobulle qui explique l'action (`tip`).
 */
function Half({
  line,
  side,
  selected,
  gutter,
  path,
  security,
  tokens,
  eol,
  marks,
  current,
}: {
  line: DiffLine | null;
  side: 'old' | 'new';
  selected: boolean;
  gutter: GutterProps;
  path?: string;
  /** Problèmes de sécurité de la ligne (côté nouveau seulement). */
  security?: Problem[];
  tokens?: Token[];
  eol: boolean;
  marks?: Mark[];
  current: number | null;
}) {
  if (!line) return <div className="diff-line blank" />;
  return (
    <div className={`diff-line ${line.kind}${selected ? ' selected' : ''}`}>
      {security && path && <SecurityMark path={path} problems={security} />}
      <span className="diff-gutter" {...gutter}>
        <span className="ln">{side === 'old' ? line.oldNo : line.newNo}</span>
      </span>
      <Code tokens={tokens} fallback={line.text} eol={eol} marks={marks} current={current} />
    </div>
  );
}
