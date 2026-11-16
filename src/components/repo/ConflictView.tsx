import { AnimatePresence, motion } from 'motion/react';
import { openInSystem } from '../../lib/open';
import {
  AppWindow,
  ArrowLeft,
  Check,
  ChevronsDownUp,
  CircleCheck,
  Copy,
  FileText,
  FileWarning,
  PencilLine,
  Space,
  Sparkles,
  Swords,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { ensureMergeTool } from '../../lib/programs';
import {
  buildResolution,
  changedLines,
  hasConflictMarkers,
  parseConflicts,
  unresolvedCount,
  whitespaceOnly,
  type ConflictChoice,
  type ConflictChunk,
  type ParsedConflicts,
} from '../../lib/conflict';
import { splitPath } from '../../lib/format';
import { highlightLines, languageOf, revealWhitespace, type Token } from '../../lib/highlight';
import type { DirNode } from '../../lib/fileTree';
import type { ConflictFile, FileChange } from '../../lib/types';
import { useLayout } from '../../store/layout';
import { useRepo, useRepos } from '../../store/repos';
import { useSettings } from '../../store/settings';
import { attempt, errorText, notify } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';
import { openMenu, type MenuItem } from '../Menu';
import { Splitter } from '../Splitter';
import { Empty, Spinner } from '../ui';
import { Code } from './CodeParts';
import { DiffToggles } from './DiffToggles';
import { useAiResolutions } from './conflictAi';
import type { AiResolution } from '../../lib/assist';
import { openAiSettings, useAiEnabled, useAiReady } from '../../store/assist';
import { FileList, FileViewToggle, type TreeControls } from './FileList';

/**
 * Assistant de résolution des conflits : fichiers en conflit à gauche ; pour chaque
 * conflit, les deux versions côte à côte et un choix (la nôtre, la leur, les deux…) ; le
 * résultat est modifiable à la main avant de marquer le fichier comme résolu.
 */
/** Erreur du moteur levée côté interface (même forme que les siennes). */
const fail = (code: string, subject?: string): never => {
  throw { code, subject };
};

export function ConflictView({ path, initialFile }: { path: string; initialFile: string | null }) {
  const t = useT();
  const repo = useRepo(path);
  const [files, setFiles] = useState<ConflictFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<string | null>(initialFile);
  const state = repo?.info?.state ?? 'clean';
  const filesWidth = useLayout((s) => s.sizes.conflictFiles);

  // Rechargé après chaque résolution (astuce React : un compteur dans l'état sert de
  // déclencheur pour l'effet).
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    backend.conflicts(path).then(
      (list) => {
        if (!alive) return;
        setFiles(list);
        setError(null);
        setCurrent((c) => (c && list.some((f) => f.path === c) ? c : (list[0]?.path ?? null)));
      },
      (e) => alive && setError(errorText(e)),
    );
    return () => {
      alive = false;
    };
  }, [path, version]);

  const back = () => useRepos.getState().setView(path, { kind: 'graph' });

  // Outil de fusion externe (Réglages › Git) : fichier en cours de résolution dans l'outil.
  const tool = useSettings((s) => s.mergeTool);
  const [toolBusy, setToolBusy] = useState<string | null>(null);
  const runTool = async (f: ConflictFile) => {
    if (!tool || toolBusy) return;
    setToolBusy(f.path);
    // Outil approuvé d'abord (confirmation du système s'il a changé), puis lancé.
    const result = await attempt(t('repo.conflicts.toolFailed', { tool: tool.name }), async () => {
      if (!(await ensureMergeTool(tool))) fail('programNotApproved', tool.path);
      return backend.runMergeTool(path, f.path);
    });
    setToolBusy(null);
    if (!result) return;
    if (!result.changed) return notify.info(t('repo.conflicts.toolUnchanged', { tool: tool.name }));
    // Le fichier a changé : la vue relit son contenu, qu'il soit résolu ou non.
    setVersion((v) => v + 1);
    if (result.markers) return notify.info(t('repo.conflicts.toolMarkers', { tool: tool.name }));
    confirm({
      title: t('repo.conflicts.toolResolvedTitle', { file: splitPath(f.path).file }),
      message: t('repo.conflicts.toolResolvedMessage', { tool: tool.name }),
      confirm: t('repo.conflicts.toolResolve'),
      onConfirm: async () => {
        if (result.content !== null) return apply(f, result.content);
        // Binaire : le fichier écrit par l'outil est indexé tel quel.
        const ok = await attempt(t('repo.conflicts.resolveFailed'), () =>
          backend.stage(path, [f.path]).then(() => true),
        );
        if (!ok) return;
        notify.success(t('repo.conflicts.resolvedFile', { file: splitPath(f.path).file }));
        await useRepos.getState().refresh(path);
        setVersion((v) => v + 1);
      },
    });
  };
  const file = files?.find((f) => f.path === current) ?? null;

  const resolved = (content: string | 'ours' | 'theirs') =>
    file ? resolveFile(file, content) : Promise.resolve();

  const resolveFile = async (file: ConflictFile, content: string | 'ours' | 'theirs') => {
    // Garder un côté entier écrase l'autre (et les retouches faites ici) : on confirme.
    if (content === 'ours' || content === 'theirs') {
      confirm({
        title: t('repo.conflicts.takeSideTitle', {
          label: content === 'ours' ? file.oursLabel : file.theirsLabel,
        }),
        message: t('repo.conflicts.takeSideMessage', { file: splitPath(file.path).file }),
        confirm: t('repo.conflicts.takeSideConfirm'),
        danger: true,
        onConfirm: () => apply(file, content),
      });
      return;
    }
    await apply(file, content);
  };

  const apply = async (file: ConflictFile, content: string | 'ours' | 'theirs') => {
    // `attempt` rend `undefined` en cas d'échec : l'opération elle-même ne rend rien
    // (`null` depuis Tauri, `undefined` en démo), d'où le `true` ajouté.
    const ok = await attempt(t('repo.conflicts.resolveFailed'), () =>
      (content === 'ours' || content === 'theirs'
        ? backend.resolveWith(path, file.path, content)
        : backend.resolveConflict(path, file.path, content)
      ).then(() => true),
    );
    if (!ok) return;
    notify.success(t('repo.conflicts.resolvedFile', { file: splitPath(file.path).file }));
    await useRepos.getState().refresh(path);
    setVersion((v) => v + 1);
  };

  // Les fichiers en conflit, au format des listes de fichiers (liste ou arborescence).
  const changes = useMemo<FileChange[]>(
    () =>
      (files ?? []).map((f) => ({
        path: f.path,
        oldPath: null,
        status: 'conflicted',
        additions: 0,
        deletions: 0,
        binary: f.binary,
      })),
    [files],
  );

  const copyText = (text: string) => {
    void navigator.clipboard.writeText(text);
    notify.flash(t('repo.menus.copied'));
  };

  const fileMenu = (f: ConflictFile): MenuItem[] => [
    `#${f.path}`,
    tool
      ? {
          label: t('repo.conflicts.openInTool', { tool: tool.name }),
          icon: <AppWindow size={15} />,
          disabled: !!toolBusy,
          onClick: () => void runTool(f),
        }
      : {
          label: t('repo.conflicts.chooseTool'),
          icon: <AppWindow size={15} />,
          onClick: () => useUi.getState().open({ kind: 'settings', section: 'git' }),
        },
    {
      label: t('repo.menus.resolveFile'),
      icon: <Swords size={15} />,
      onClick: () => setCurrent(f.path),
    },
    {
      label: t('repo.menus.takeOurs'),
      onClick: () => void resolveFile(f, 'ours'),
    },
    {
      label: t('repo.menus.takeTheirs'),
      onClick: () => void resolveFile(f, 'theirs'),
    },
    '-',
    {
      label: t('repo.menus.copyPath'),
      icon: <Copy size={15} />,
      onClick: () => copyText(f.path),
    },
    {
      label: t('repo.menus.openFile'),
      icon: <FileText size={15} />,
      onClick: () => void openInSystem(`${path}/${f.path}`),
    },
  ];

  const dirMenu = (e: React.MouseEvent, dir: DirNode, tree: TreeControls) =>
    openMenu(e, [
      `#${dir.path}`,
      {
        label: t('repo.menus.copyPath'),
        icon: <Copy size={15} />,
        onClick: () => copyText(dir.path),
      },
      '-',
      { label: t('repo.menus.expandAll'), onClick: tree.expandAll },
      { label: t('repo.menus.collapseAll'), onClick: tree.collapseAll },
    ]);

  return (
    <div className="conflicts">
      <div className="conflicts-header">
        <button type="button" className="icon-btn" title={t('repo.conflicts.back')} onClick={back}>
          <ArrowLeft size={17} />
        </button>
        <Swords size={16} className="conflicts-icon" />
        <h3>{t('repo.conflicts.title')}</h3>
        <span className="grow" />
        {files && files.length > 0 && (
          <span className="badge error">
            {t('repo.conflicts.remaining', { count: files.length })}
          </span>
        )}
      </div>

      {error ? (
        <Empty icon={<FileWarning size={36} />} title={t('repo.conflicts.unavailable')}>
          {error}
        </Empty>
      ) : !files ? (
        <div className="details-loading">
          <Spinner />
        </div>
      ) : files.length === 0 ? (
        <Empty
          icon={<CircleCheck size={44} className="ok-icon" />}
          title={t('repo.conflicts.allResolved')}
        >
          <p>{t('repo.conflicts.allResolvedBody')}</p>
          {state !== 'clean' && (
            <div className="row-gap">
              <button
                type="button"
                className="btn primary"
                onClick={() => void git.continueOperation(path, null)}
              >
                {t(
                  state === 'merge'
                    ? 'repo.conflicts.continueMerge'
                    : state === 'rebase'
                      ? 'repo.conflicts.continueRebase'
                      : 'repo.conflicts.continueOperation',
                )}
              </button>
              <button type="button" className="btn ghost" onClick={back}>
                {t('repo.conflicts.backToGraph')}
              </button>
            </div>
          )}
        </Empty>
      ) : (
        <div className="conflicts-body">
          <div className="conflicts-files" style={{ width: filesWidth }}>
            <div className="conflicts-files-head">
              <span className="grow">
                {t('repo.conflicts.files')} <span className="faint">{files.length}</span>
              </span>
              <FileViewToggle />
            </div>
            <div className="conflicts-files-list">
              <FileList
                files={changes}
                selected={current}
                onOpen={(f) => setCurrent(f.path)}
                onContextMenu={(e, f) => {
                  const conflict = files.find((c) => c.path === f.path);
                  if (conflict) openMenu(e, fileMenu(conflict));
                }}
                onDirContextMenu={dirMenu}
              />
            </div>
          </div>
          <Splitter panel="conflictFiles" edge="end" />
          {file && (
            <Resolver
              key={file.path}
              path={path}
              file={file}
              onResolved={resolved}
              toolName={tool?.name ?? null}
              toolBusy={toolBusy === file.path}
              onTool={() => void runTool(file)}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** Choix proposés pour chaque conflit (libellés : `repo.conflicts.choices.<clé>`). */
const CHOICES = [
  { value: 'ours', key: 'ours' },
  { value: 'theirs', key: 'theirs' },
  { value: 'ours-theirs', key: 'both' },
  { value: 'theirs-ours', key: 'bothReversed' },
] as const satisfies readonly { value: ConflictChoice; key: string }[];

/** Au-delà, pas de coloration (lisibilité gardée, pas de ralentissement). */
const MAX_HIGHLIGHT_LINES = 20_000;

const plain = (lines: string[]): Token[][] => lines.map((text) => [{ text, cls: '' }]);

/** Jetons colorés de chaque bloc, par côté. */
interface ChunkTokens {
  /** Bloc commun : version « nôtre » ; conflit : côté nôtre. */
  ours: Token[][];
  /** Bloc commun : version « leur » ; conflit : côté leur. */
  theirs: Token[][];
  base: Token[][] | null;
}

/**
 * Colore les deux versions du fichier en entier (blocs communs + un côté des conflits) puis
 * redécoupe par bloc : une chaîne ou un commentaire sur plusieurs lignes reste bien coloré.
 */
function highlightChunks(parsed: ParsedConflicts, language: string | null): ChunkTokens[] {
  const side = (which: 'ours' | 'theirs') => {
    const blocks = parsed.chunks.map((c) => (c.kind === 'common' ? c.lines : c[which]));
    const all = blocks.flat();
    const tokens =
      language && all.length <= MAX_HIGHLIGHT_LINES ? highlightLines(all, language) : plain(all);
    let offset = 0;
    return blocks.map((lines) => {
      const part = tokens.slice(offset, offset + lines.length);
      offset += lines.length;
      return part;
    });
  };
  const ours = side('ours');
  const theirs = side('theirs');
  return parsed.chunks.map((c, i) => ({
    ours: ours[i],
    theirs: theirs[i],
    base:
      c.kind === 'conflict' && c.base
        ? language
          ? highlightLines(c.base, language)
          : plain(c.base)
        : null,
  }));
}

/**
 * Lignes de code (colorées, symboles invisibles si demandé). Astuce React : chaque ligne
 * est un `Code` mémoïsé, seules les lignes dont les jetons changent sont redessinées.
 */
function CodeLines({
  lines,
  tokens,
  whitespace,
  changed,
}: {
  lines: string[];
  tokens?: Token[][];
  whitespace: boolean;
  changed?: boolean[];
}) {
  return (
    <>
      {lines.map((line, i) => {
        const base = tokens?.[i] ?? [{ text: line, cls: '' }];
        return (
          <span key={i} className={`cf-line${changed?.[i] ? ' changed' : ''}`}>
            <Code
              tokens={whitespace ? revealWhitespace(base) : base}
              fallback={line}
              eol={whitespace}
            />
          </span>
        );
      })}
    </>
  );
}

function Resolver({
  path,
  file,
  onResolved,
  toolName,
  toolBusy,
  onTool,
}: {
  path: string;
  file: ConflictFile;
  /** Outil de fusion externe choisi (`null` : aucun). */
  toolName: string | null;
  toolBusy: boolean;
  onTool: () => void;
  onResolved: (content: string | 'ours' | 'theirs') => Promise<void>;
}) {
  const resultHeight = useLayout((s) => s.sizes.resolverResult);
  const t = useT();
  const ignoreWhitespace = useSettings((s) => s.ignoreWhitespace);
  const showWhitespace = useSettings((s) => s.showWhitespace);
  const syntaxHighlight = useSettings((s) => s.syntaxHighlight);
  const wrap = useSettings((s) => s.diffWrap);
  const text = file.current;
  const parsed = useMemo(() => parseConflicts(text), [text]);
  const [choices, setChoices] = useState<ConflictChoice[]>([]);
  const [edited, setEdited] = useState<string | null>(null);
  const [showBase, setShowBase] = useState(false);
  // Aide IA : propositions par conflit, et conflits où l'utilisateur garde la proposition.
  const ai = useAiResolutions(path, file, parsed);
  const aiReady = useAiReady();
  const aiEnabled = useAiEnabled();
  const [aiPicked, setAiPicked] = useState<ReadonlySet<number>>(new Set());
  const custom = useMemo(() => {
    const texts: (string | undefined)[] = [];
    for (const index of aiPicked) {
      const proposal = ai.proposals.get(index);
      if (proposal) texts[index] = proposal.lines.join('\n');
    }
    return texts;
  }, [aiPicked, ai.proposals]);
  const result = edited ?? buildResolution(parsed, choices, custom);
  const left = edited === null ? unresolvedCount(parsed, choices, custom) : 0;
  // Un résultat qui garde des marqueurs (conflit non reconnu, texte édité à la main) n'est
  // pas marqué résolu sans prévenir : le fichier commité les contiendrait.
  const markResolved = () => {
    if (!hasConflictMarkers(result)) return void onResolved(result);
    confirm({
      title: t('repo.conflicts.markersLeftTitle'),
      message: t('repo.conflicts.markersLeftMessage', { file: splitPath(file.path).file }),
      confirm: t('repo.conflicts.markersLeftConfirm'),
      danger: true,
      onConfirm: () => void onResolved(result),
    });
  };
  const choose = (index: number, choice: ConflictChoice) => {
    setChoices((c) => {
      const next = c.slice();
      next[index] = next[index] === choice ? 'none' : choice;
      return next;
    });
    setAiPicked((picked) => {
      const next = new Set(picked);
      next.delete(index);
      return next;
    });
  };
  const pickAi = (indexes: number[], toggle: boolean) => {
    setAiPicked((picked) => {
      const next = new Set(picked);
      for (const index of indexes) {
        if (toggle && picked.has(index)) next.delete(index);
        else next.add(index);
      }
      return next;
    });
    setChoices((c) => {
      const next = c.slice();
      for (const index of indexes) next[index] = 'none';
      return next;
    });
  };
  const hasBase = parsed.chunks.some((c) => c.kind === 'conflict' && c.base);

  const language = syntaxHighlight ? languageOf(file.path) : null;
  const tokens = useMemo(() => highlightChunks(parsed, language), [parsed, language]);
  const resultLines = useMemo(() => result.split(/\r?\n/), [result]);
  const resultTokens = useMemo(
    () =>
      language && resultLines.length <= MAX_HIGHLIGHT_LINES
        ? highlightLines(resultLines, language)
        : undefined,
    [resultLines, language],
  );

  // Conflits d'espaces encore sans choix : résolus d'un clic quand les espaces sont ignorés.
  const whitespaceConflicts = useMemo(
    () =>
      parsed.chunks.filter((c): c is ConflictChunk => c.kind === 'conflict' && whitespaceOnly(c)),
    [parsed],
  );
  const pendingWhitespace = whitespaceConflicts.filter(
    (c) => (choices[c.index] ?? 'none') === 'none',
  );

  if (file.binary) {
    return (
      <div className="resolver">
        <Empty icon={<FileWarning size={36} />} title={t('repo.conflicts.binaryTitle')}>
          <p>{t('repo.conflicts.binaryBody')}</p>
          <div className="row-gap">
            {toolName && (
              <button type="button" className="btn" disabled={toolBusy} onClick={onTool}>
                {toolBusy ? <Spinner size={13} /> : <AppWindow size={14} />}{' '}
                {toolBusy
                  ? t('repo.conflicts.toolWaiting', { tool: toolName })
                  : t('repo.conflicts.openInTool', { tool: toolName })}
              </button>
            )}
            <button type="button" className="btn" onClick={() => void onResolved('ours')}>
              {t('repo.conflicts.keepOurs', { label: file.oursLabel })}
            </button>
            <button type="button" className="btn" onClick={() => void onResolved('theirs')}>
              {t('repo.conflicts.keepTheirs', { label: file.theirsLabel })}
            </button>
          </div>
        </Empty>
      </div>
    );
  }

  return (
    <div className={`resolver${wrap ? ' wrap' : ''}`}>
      <div className="resolver-toolbar">
        <span className="resolver-side ours">
          {t('repo.conflicts.oursSide', { label: file.oursLabel })}
        </span>
        <span className="resolver-side theirs">
          {t('repo.conflicts.theirsSide', { label: file.theirsLabel })}
        </span>
        <span className="grow" />
        {hasBase && (
          <button
            type="button"
            className={`btn small ghost${showBase ? ' active' : ''}`}
            onClick={() => setShowBase(!showBase)}
          >
            <ChevronsDownUp size={13} /> {t('repo.conflicts.showBase')}
          </button>
        )}
        {toolName && (
          <button
            type="button"
            className="btn small"
            disabled={toolBusy}
            title={t('repo.conflicts.openInToolHint', { tool: toolName })}
            onClick={onTool}
          >
            {toolBusy ? <Spinner size={12} /> : <AppWindow size={13} />}{' '}
            {toolBusy
              ? t('repo.conflicts.toolWaiting', { tool: toolName })
              : t('repo.conflicts.openInTool', { tool: toolName })}
          </button>
        )}
        {!aiEnabled ? null : ai.running ? (
          <button type="button" className="btn small" onClick={ai.stop}>
            <Spinner size={12} /> {t('assist.conflicts.stop')}
          </button>
        ) : (
          <button
            type="button"
            className="btn small ghost conflicts-ai-btn"
            title={t('assist.conflicts.actionTitle')}
            disabled={edited !== null || parsed.count === 0}
            onClick={() => (aiReady ? void ai.start() : openAiSettings())}
          >
            <Sparkles size={13} /> {t('assist.conflicts.action')}
          </button>
        )}
        {aiEnabled && ai.proposals.size > 0 && !ai.running && (
          <button
            type="button"
            className="btn small"
            disabled={edited !== null}
            onClick={() => pickAi([...ai.proposals.keys()], false)}
          >
            <Check size={13} /> {t('assist.conflicts.acceptAll')}
          </button>
        )}
        <button
          type="button"
          className="btn small"
          onClick={() => void onResolved('ours')}
          title={t('repo.conflicts.wholeFile')}
        >
          {t('repo.conflicts.takeAllOurs')}
        </button>
        <button
          type="button"
          className="btn small"
          onClick={() => void onResolved('theirs')}
          title={t('repo.conflicts.wholeFile')}
        >
          {t('repo.conflicts.takeAllTheirs')}
        </button>
      </div>

      <div className="diff-options resolver-options">
        <DiffToggles />
        {ignoreWhitespace && pendingWhitespace.length > 0 && edited === null && (
          <>
            <span className="diff-options-sep" />
            <button
              type="button"
              className="btn small"
              data-tip={t('repo.conflicts.resolveWhitespaceHint', { label: file.oursLabel })}
              onClick={() =>
                setChoices((c) => {
                  const next = c.slice();
                  for (const chunk of pendingWhitespace) next[chunk.index] = 'ours';
                  return next;
                })
              }
            >
              <Check size={13} />
              {t('repo.conflicts.resolveWhitespace', { count: pendingWhitespace.length })}
            </button>
          </>
        )}
      </div>

      <div className="resolver-scroll">
        {parsed.count === 0 && <div className="resolver-note">{t('repo.conflicts.noMarkers')}</div>}
        {parsed.chunks.map((chunk, i) =>
          chunk.kind === 'common' ? (
            <CommonLines
              key={i}
              lines={chunk.lines}
              tokens={tokens[i].ours}
              whitespace={showWhitespace}
              first={i === 0}
              last={i === parsed.chunks.length - 1}
            />
          ) : (
            <ConflictCard
              key={i}
              chunk={chunk}
              tokens={tokens[i]}
              whitespace={showWhitespace}
              ignoreWhitespace={ignoreWhitespace}
              showBase={showBase}
              choice={choices[chunk.index] ?? 'none'}
              disabled={edited !== null}
              onChoose={(choice) => choose(chunk.index, choice)}
              labels={[file.oursLabel, file.theirsLabel]}
              language={language}
              proposal={aiEnabled ? ai.proposals.get(chunk.index) : undefined}
              aiPicked={aiPicked.has(chunk.index)}
              onPickAi={() => pickAi([chunk.index], true)}
            />
          ),
        )}
      </div>

      <Splitter panel="resolverResult" edge="start" orientation="horizontal" />
      <div className="resolver-result" style={{ height: resultHeight }}>
        <div className="resolver-result-head">
          <strong>{t('repo.conflicts.result')}</strong>
          <span className="muted">
            {edited !== null
              ? t('repo.conflicts.editedByHand')
              : left
                ? t('repo.conflicts.unresolved', { count: left })
                : t('repo.conflicts.ready')}
          </span>
          <span className="grow" />
          {edited === null ? (
            <button type="button" className="btn small ghost" onClick={() => setEdited(result)}>
              <PencilLine size={13} /> {t('repo.conflicts.edit')}
            </button>
          ) : (
            <button type="button" className="btn small ghost" onClick={() => setEdited(null)}>
              {t('repo.conflicts.backToChoices')}
            </button>
          )}
          <button
            type="button"
            className="btn small primary"
            disabled={left > 0}
            title={left ? t('repo.conflicts.chooseEach') : undefined}
            onClick={markResolved}
          >
            <Check size={14} /> {t('repo.conflicts.markResolved')}
          </button>
        </div>
        {edited !== null ? (
          <textarea
            className="resolver-editor mono"
            value={edited}
            spellCheck={false}
            onChange={(e) => setEdited(e.target.value)}
          />
        ) : (
          <pre className="resolver-preview mono">
            <CodeLines lines={resultLines} tokens={resultTokens} whitespace={showWhitespace} />
          </pre>
        )}
      </div>
    </div>
  );
}

function CommonLines({
  lines,
  tokens,
  whitespace,
  first,
  last,
}: {
  lines: string[];
  tokens: Token[][];
  whitespace: boolean;
  first: boolean;
  last: boolean;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const context = 3;
  const block = (from: number, to: number) => (
    <pre className="common-lines">
      <CodeLines
        lines={lines.slice(from, to)}
        tokens={tokens.slice(from, to)}
        whitespace={whitespace}
      />
    </pre>
  );
  if (open || lines.length <= context * 2 + 1) return block(0, lines.length);
  const head = first ? 0 : context;
  const tail = last ? 0 : context;
  const hidden = lines.length - head - tail;
  return (
    <div>
      {head > 0 && block(0, head)}
      <button type="button" className="common-toggle" onClick={() => setOpen(true)}>
        ··· {t('repo.conflicts.identicalLines', { count: hidden })} ···
      </button>
      {tail > 0 && block(lines.length - tail, lines.length)}
    </div>
  );
}

function ConflictCard({
  chunk,
  tokens,
  whitespace,
  ignoreWhitespace,
  choice,
  showBase,
  disabled,
  onChoose,
  labels,
  language,
  proposal,
  aiPicked,
  onPickAi,
}: {
  chunk: ConflictChunk;
  tokens: ChunkTokens;
  whitespace: boolean;
  ignoreWhitespace: boolean;
  choice: ConflictChoice;
  showBase: boolean;
  disabled: boolean;
  onChoose: (choice: ConflictChoice) => void;
  /** Noms des deux côtés (branche courante, branche fusionnée ou rejouée). */
  labels: [string, string];
  language: string | null;
  /** Proposition de l'IA pour ce conflit, et si l'utilisateur la garde. */
  proposal?: AiResolution;
  aiPicked: boolean;
  onPickAi: () => void;
}) {
  const t = useT();
  const proposalTokens = useMemo(
    () =>
      proposal && language && proposal.lines.length <= MAX_HIGHLIGHT_LINES
        ? highlightLines(proposal.lines, language)
        : undefined,
    [proposal, language],
  );
  // Espaces ignorés : un conflit d'espaces seulement est replié (rien d'utile à comparer).
  const wsOnly = useMemo(() => whitespaceOnly(chunk), [chunk]);
  const folded = ignoreWhitespace && wsOnly;
  const [expanded, setExpanded] = useState(false);
  const changed = useMemo(
    () => changedLines(chunk.ours, chunk.theirs, ignoreWhitespace),
    [chunk, ignoreWhitespace],
  );
  const picked = (side: 'ours' | 'theirs') =>
    choice === side || choice === 'ours-theirs' || choice === 'theirs-ours';
  const decided = choice !== 'none' || aiPicked;
  const sideClass = (side: 'ours' | 'theirs') =>
    `conflict-side ${side}${picked(side) ? ' picked' : ''}${decided && !picked(side) ? ' dropped' : ''}`;
  return (
    <motion.div
      className={`conflict-card${decided ? ' done' : ''}${folded ? ' ws-only' : ''}`}
      layout
    >
      <div className="conflict-card-head">
        <span>{t('repo.conflicts.conflictN', { n: chunk.index + 1 })}</span>
        {folded && (
          <span className="badge" data-tip={t('repo.conflicts.whitespaceOnlyHint')}>
            <Space size={11} /> {t('repo.conflicts.whitespaceOnly')}
          </span>
        )}
        {folded && (
          <button type="button" className="btn small ghost" onClick={() => setExpanded(!expanded)}>
            {t(
              expanded ? 'repo.conflicts.hideWhitespaceDiff' : 'repo.conflicts.showWhitespaceDiff',
            )}
          </button>
        )}
        <span className="grow" />
        {CHOICES.map((c) => {
          // « La nôtre » et « La leur » portent le nom de leur branche : plus parlant qu'un
          // côté abstrait quand on fusionne release/x dans feature/y.
          const label =
            c.key === 'ours'
              ? t('repo.conflicts.choices.oursWith', { label: labels[0] })
              : c.key === 'theirs'
                ? t('repo.conflicts.choices.theirsWith', { label: labels[1] })
                : t(`repo.conflicts.choices.${c.key}`);
          return (
            <button
              key={c.value}
              type="button"
              className={`btn small conflict-choice${choice === c.value ? ' primary' : ' ghost'}`}
              title={`${label} — ${t(`repo.conflicts.choices.${c.key}Title`)}`}
              disabled={disabled}
              onClick={() => onChoose(c.value)}
            >
              {label}
            </button>
          );
        })}
        {chunk.base && (
          <button
            type="button"
            className={`btn small${choice === 'base' ? ' primary' : ' ghost'}`}
            title={t('repo.conflicts.choices.baseTitle')}
            disabled={disabled}
            onClick={() => onChoose('base')}
          >
            {t('repo.conflicts.choices.base')}
          </button>
        )}
        {proposal && (
          <button
            type="button"
            className={`btn small conflict-ai-choice${aiPicked ? ' primary' : ' ghost'}`}
            title={t('assist.conflicts.choiceTitle')}
            disabled={disabled}
            onClick={onPickAi}
          >
            <Sparkles size={12} /> {t('assist.conflicts.choice')}
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {(!folded || expanded) && (
          <motion.div
            className="conflict-sides"
            initial={folded ? { height: 0, opacity: 0 } : false}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
          >
            <pre className={sideClass('ours')}>
              {chunk.ours.length ? (
                <CodeLines
                  lines={chunk.ours}
                  tokens={tokens.ours}
                  whitespace={whitespace}
                  changed={changed.a}
                />
              ) : (
                ' '
              )}
            </pre>
            <pre className={sideClass('theirs')}>
              {chunk.theirs.length ? (
                <CodeLines
                  lines={chunk.theirs}
                  tokens={tokens.theirs}
                  whitespace={whitespace}
                  changed={changed.b}
                />
              ) : (
                ' '
              )}
            </pre>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {showBase && chunk.base && (
          <motion.pre
            className="conflict-side base"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
          >
            {chunk.base.length ? (
              <CodeLines
                lines={chunk.base}
                tokens={tokens.base ?? undefined}
                whitespace={whitespace}
              />
            ) : (
              ' '
            )}
          </motion.pre>
        )}
      </AnimatePresence>
      <AnimatePresence initial={false}>
        {proposal && (
          <motion.div
            className={`conflict-ai${aiPicked ? ' picked' : ''}`}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
          >
            <div className="conflict-ai-why">
              <Sparkles size={12} />
              <span>
                <strong>{t('assist.conflicts.proposal')}</strong> — {proposal.why}
              </span>
            </div>
            <pre className="conflict-side ai">
              {proposal.lines.length ? (
                <CodeLines lines={proposal.lines} tokens={proposalTokens} whitespace={whitespace} />
              ) : (
                ' '
              )}
            </pre>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
