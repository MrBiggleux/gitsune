import {
  Asterisk,
  Bot,
  ChevronDown,
  Eye,
  FileCode2,
  FileText,
  FolderTree,
  Gem,
  Link2,
  MessageSquareText,
  MousePointer2,
  PencilLine,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  SquareTerminal,
  Trash2,
  Wand2,
  Wind,
  Globe,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useT } from '../../i18n';
import {
  AI_KINDS,
  AI_TEMPLATES,
  AI_TOOLS,
  claudeImporting,
  frontmatterFields,
  importsAgents,
  matchCatalogue,
  parseFrontmatter,
  setFrontmatterField,
  slugify,
  type AiTemplate,
} from '../../lib/aiAssistants';
import { backend } from '../../lib/backend';
import type { AiFile, AiFiles, AiKind, AiTool, GlobalSkill } from '../../lib/types';
import { useRepos } from '../../store/repos';
import { attempt, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { useLinkRules } from '../LinkedText';
import { Markdown } from '../Markdown';
import { openMenuBelow, type MenuItem } from '../Menu';
import { Segmented, Spinner } from '../ui';

const TOOL_ICONS: Record<AiTool, ReactNode> = {
  claude: <Asterisk size={14} />,
  copilot: <Bot size={14} />,
  codex: <SquareTerminal size={14} />,
  cursor: <MousePointer2 size={14} />,
  gemini: <Gem size={14} />,
  windsurf: <Wind size={14} />,
};

const KIND_ICONS: Record<AiKind, ReactNode> = {
  instructions: <FileText size={14} />,
  skill: <Wand2 size={14} />,
  prompt: <MessageSquareText size={14} />,
  agent: <Bot size={14} />,
  settings: <Settings2 size={14} />,
};

/** Contenu d'un fichier ouvert : lu sur le disque, et brouillon en cours d'édition. */
interface Doc {
  saved: string;
  draft: string;
  /** Créé depuis un modèle, pas encore enregistré. */
  fresh?: boolean;
}

const isMarkdown = (rel: string) => /\.mdc?$/i.test(rel);
const baseName = (rel: string) => rel.slice(rel.lastIndexOf('/') + 1);
/** Deux derniers éléments du chemin (`revue/SKILL.md`) : le chemin complet est en infobulle. */
const shortPath = (rel: string) => rel.split('/').slice(-2).join('/');

/** Fichier encore inconnu du moteur (créé ici, pas encore enregistré). */
function freshFile(rel: string, content: string): AiFile | null {
  const match = matchCatalogue(rel);
  if (!match) return null;
  const { fields } = parseFrontmatter(content);
  return {
    path: rel,
    kind: match.kind,
    tools: match.tools,
    name: fields.name ?? null,
    description: fields.description ?? null,
    applyTo: fields.applyTo ?? null,
    scope: match.scope,
    size: content.length,
    state: 'untracked',
    local: match.local,
    extraFiles: 0,
  };
}

/**
 * Paramètres du dépôt : fichiers des assistants IA (instructions, skills, prompts, agents,
 * réglages), édités et enregistrés sur le disque sans commit, création depuis des modèles
 * et « source unique » (AGENTS.md importé par CLAUDE.md).
 */
export function AiAssistantsSettings({
  path,
  onDirtyChange,
}: {
  path: string;
  /** Des modifications ne sont pas enregistrées (la fenêtre demande avant de les perdre). */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const t = useT();
  const [data, setData] = useState<AiFiles | null>(null);
  const [docs, setDocs] = useState<Record<string, Doc>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [tool, setTool] = useState<AiTool | null>(null);
  const [creating, setCreating] = useState<AiTemplate | null>(null);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      setData(await backend.aiFiles(path));
    } catch (e) {
      notify.error(t('ai.loadFailed'), e);
      setData({ files: [], truncated: false, elapsedMs: 0 });
    }
  }, [path, t]);

  useEffect(() => {
    let alive = true;
    backend
      .aiFiles(path)
      .then((found) => alive && setData(found))
      .catch((e) => {
        notify.error(t('ai.loadFailed'), e);
        if (alive) setData({ files: [], truncated: false, elapsedMs: 0 });
      });
    return () => {
      alive = false;
    };
  }, [path, t]);

  // Fichiers du disque, plus ceux créés ici et pas encore enregistrés.
  const files = useMemo(() => {
    const list = [...(data?.files ?? [])];
    for (const [rel, doc] of Object.entries(docs)) {
      if (doc.fresh && !list.some((f) => f.path === rel)) {
        const file = freshFile(rel, doc.draft);
        if (file) list.push(file);
      }
    }
    return list;
  }, [data, docs]);

  const dirtyPaths = useMemo(
    () => Object.entries(docs).filter(([, d]) => d.fresh || d.draft !== d.saved),
    [docs],
  );
  const dirty = dirtyPaths.length > 0;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  // Lecture paresseuse du fichier choisi.
  useEffect(() => {
    if (!selected || docs[selected]) return;
    let alive = true;
    backend
      .readRepoFile(path, selected)
      .then((text) => alive && setDocs((d) => ({ ...d, [selected]: { saved: text, draft: text } })))
      .catch((e) => {
        notify.error(t('ai.editor.loadFailed', { path: selected }), e);
        if (alive) setSelected(null);
      });
    return () => {
      alive = false;
    };
  }, [path, selected, docs, t]);

  // CLAUDE.md lu pour savoir s'il importe déjà AGENTS.md (source unique).
  const hasAgents = files.some((f) => f.path === 'AGENTS.md' && !docs['AGENTS.md']?.fresh);
  const hasClaude = files.some((f) => f.path === 'CLAUDE.md' && !docs['CLAUDE.md']?.fresh);
  const [claudeText, setClaudeText] = useState<string | null>(null);
  useEffect(() => {
    if (!hasClaude) return;
    let alive = true;
    backend
      .readRepoFile(path, 'CLAUDE.md')
      .then((text) => alive && setClaudeText(text))
      .catch(() => alive && setClaudeText(null));
    return () => {
      alive = false;
    };
  }, [path, hasClaude, data]);

  const afterWrite = async () => {
    await reload();
    // Les fichiers écrits apparaissent dans les modifications du dépôt.
    await useRepos.getState().refresh(path);
  };

  /** Change de fichier ; un brouillon reste en mémoire (rien n'est perdu en passant). */
  const select = (rel: string | null) => {
    setCreating(null);
    setSelected(rel);
    if (rel && !isMarkdown(rel)) setMode('edit');
  };

  const save = async (rel: string) => {
    const doc = docs[rel];
    if (!doc) return;
    setBusy(true);
    const ok = await attempt(t('ai.editor.saveFailed', { path: rel }), () =>
      backend.writeRepoFile(path, rel, doc.draft).then(() => true),
    );
    setBusy(false);
    if (ok === undefined) return;
    setDocs((d) => ({ ...d, [rel]: { saved: doc.draft, draft: doc.draft } }));
    if (rel === 'CLAUDE.md') setClaudeText(doc.draft);
    notify.success(t('ai.editor.saved', { path: rel }), undefined, { path });
    await afterWrite();
  };

  const revert = (rel: string) => {
    const doc = docs[rel];
    if (!doc) return;
    if (doc.fresh) {
      setDocs(({ [rel]: _dropped, ...rest }) => rest);
      setSelected(null);
    } else setDocs((d) => ({ ...d, [rel]: { ...doc, draft: doc.saved } }));
  };

  const remove = (rel: string) =>
    confirm({
      title: t('ai.confirmDelete.title', { path: baseName(rel) }),
      message: `${rel}\n\n${t('ai.confirmDelete.message')}`,
      confirm: t('ai.confirmDelete.confirm'),
      danger: true,
      onConfirm: async () => {
        const ok = await attempt(t('ai.editor.deleteFailed', { path: rel }), () =>
          backend.deleteRepoFile(path, rel).then(() => true),
        );
        if (ok === undefined) return;
        setDocs(({ [rel]: _dropped, ...rest }) => rest);
        setSelected(null);
        notify.success(t('ai.editor.deleted', { path: rel }), undefined, { path });
        await afterWrite();
      },
    });

  /** Nouveau fichier depuis un modèle : brouillon, écrit à l'enregistrement. */
  const startTemplate = (template: AiTemplate, name = '', glob = '') => {
    const rel = template.path(slugify(name));
    if (files.some((f) => f.path === rel)) {
      notify.info(t('ai.create.exists', { path: rel }));
      select(rel);
      return;
    }
    const label = name.trim() || t(`ai.templates.${template.id}`);
    const content = template.content(label, glob.trim());
    setDocs((d) => ({ ...d, [rel]: { saved: '', draft: content, fresh: true } }));
    setTool(null);
    setCreating(null);
    setSelected(rel);
    setMode('edit');
  };

  const addMenu = (anchor: HTMLElement) => {
    const item = (template: AiTemplate): MenuItem => ({
      label:
        template.id in HINTS
          ? `${t(`ai.templates.${template.id}`)} · ${t(`ai.templateHints.${HINTS[template.id]!}`)}`
          : t(`ai.templates.${template.id}`),
      icon: KIND_ICONS[template.kind],
      onClick: () =>
        template.needs === 'none'
          ? startTemplate(template)
          : (setCreating(template), setSelected(null)),
    });
    const of = (kind: AiKind) => AI_TEMPLATES.filter((tpl) => tpl.kind === kind).map(item);
    openMenuBelow(anchor, [
      `#${t('ai.kinds.instructions')}`,
      ...of('instructions'),
      '-',
      `#${t('ai.kinds.skill')}`,
      ...of('skill'),
      '-',
      `#${t('ai.kinds.prompt')}`,
      ...of('prompt'),
    ]);
  };

  /* Source unique : AGENTS.md (Copilot, Codex, Cursor) importé par CLAUDE.md. */
  const lines = (text: string) => t('ai.editor.lines', { count: text.split('\n').length });
  const single = (() => {
    if (!data) return null;
    if (hasAgents && hasClaude && claudeText !== null && importsAgents(claudeText))
      return { kind: 'ok' as const };
    if (hasAgents && hasClaude && claudeText !== null) return { kind: 'import' as const };
    if (hasAgents && !hasClaude) return { kind: 'create' as const };
    if (!hasAgents && hasClaude && claudeText !== null && !importsAgents(claudeText))
      return { kind: 'move' as const };
    return null;
  })();
  const applySingle = (kind: 'import' | 'create' | 'move') => {
    const text = claudeText ?? '';
    const copy = {
      create: {
        title: t('ai.single.confirmCreate.title'),
        message: t('ai.single.confirmCreate.message'),
        confirm: t('ai.single.confirmCreate.confirm'),
      },
      import: {
        title: t('ai.single.confirmImport.title'),
        message: t('ai.single.confirmImport.message', { lines: lines(text) }),
        confirm: t('ai.single.confirmImport.confirm'),
      },
      move: {
        title: t('ai.single.confirmMove.title'),
        message: t('ai.single.confirmMove.message', { lines: lines(text) }),
        confirm: t('ai.single.confirmMove.confirm'),
      },
    }[kind];
    confirm({
      ...copy,
      danger: kind === 'import',
      onConfirm: async () => {
        const ok = await attempt(t('ai.single.failed'), async () => {
          if (kind === 'move') await backend.writeRepoFile(path, 'AGENTS.md', text);
          await backend.writeRepoFile(path, 'CLAUDE.md', claudeImporting());
          return true;
        });
        if (ok === undefined) return;
        setDocs(({ 'CLAUDE.md': _c, 'AGENTS.md': _a, ...rest }) => rest);
        setClaudeText(claudeImporting());
        notify.success(t('ai.single.done'), undefined, { path });
        await afterWrite();
      },
    });
  };

  if (!data) {
    return (
      <div className="ai-settings ai-loading">
        <Spinner size={16} />
      </div>
    );
  }

  const shown = tool ? files.filter((f) => f.tools.includes(tool)) : files;
  const current = selected ? files.find((f) => f.path === selected) : undefined;

  return (
    <div className="ai-settings">
      <p className="faint ai-desc">{t('ai.desc')}</p>
      <GlobalSkillsLine />
      <ToolOverview files={files} tool={tool} onTool={setTool} />
      <div className="ai-toolbar">
        <button type="button" className="btn small" onClick={(e) => addMenu(e.currentTarget)}>
          <Plus size={13} /> {t('ai.add')} <ChevronDown size={13} />
        </button>
        {single && (
          <div className={`ai-single ${single.kind}`} title={t('ai.single.hint')}>
            <Link2 size={13} />
            {single.kind === 'ok' ? (
              <span className="ellipsis">{t('ai.single.ok')}</span>
            ) : (
              <button
                type="button"
                className="link-btn ellipsis"
                onClick={() => applySingle(single.kind)}
              >
                {t(
                  single.kind === 'create'
                    ? 'ai.single.createClaude'
                    : single.kind === 'import'
                      ? 'ai.single.importIntoClaude'
                      : 'ai.single.moveToAgents',
                )}
              </button>
            )}
          </div>
        )}
      </div>
      {data.truncated && <p className="faint ai-truncated">{t('ai.truncated')}</p>}

      {files.length === 0 && !creating ? (
        <div className="ai-empty">
          <FolderTree size={32} />
          <strong>{t('ai.emptyTitle')}</strong>
          <span className="faint">{t('ai.emptyBody')}</span>
          <div className="ai-empty-actions">
            {AI_TEMPLATES.filter((tpl) => tpl.needs === 'none').map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                className="btn small"
                onClick={() => startTemplate(tpl)}
              >
                <Plus size={13} /> {t(`ai.templates.${tpl.id}`)}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="ai-panes">
          <FileList
            files={shown}
            selected={selected}
            docs={docs}
            onSelect={select}
            empty={tool ? t('ai.noMatch') : t('ai.emptyTitle')}
          />
          <div className="ai-pane">
            {creating ? (
              <CreateForm
                template={creating}
                onCancel={() => setCreating(null)}
                onCreate={(name, glob) => startTemplate(creating, name, glob)}
              />
            ) : current && docs[current.path] ? (
              <Editor
                path={path}
                file={current}
                doc={docs[current.path]}
                mode={mode}
                busy={busy}
                onMode={setMode}
                onChange={(draft) =>
                  setDocs((d) => ({ ...d, [current.path]: { ...d[current.path], draft } }))
                }
                onSave={() => void save(current.path)}
                onRevert={() => revert(current.path)}
                onDelete={() => remove(current.path)}
              />
            ) : current ? (
              <div className="ai-placeholder">
                <Spinner size={16} />
              </div>
            ) : (
              <div className="ai-placeholder faint">
                <PencilLine size={22} />
                {t('ai.editor.select')}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Indications ajoutées à certains modèles dans le menu « Ajouter ». */
const HINTS: Partial<Record<AiTemplate['id'], 'agents' | 'claude' | 'copilot'>> = {
  agents: 'agents',
  claude: 'claude',
  copilot: 'copilot',
};

/** Assistants et nombre de fichiers que chacun lit ici ; un clic filtre la liste. */
function ToolOverview({
  files,
  tool,
  onTool,
}: {
  files: AiFile[];
  tool: AiTool | null;
  onTool: (tool: AiTool | null) => void;
}) {
  const t = useT();
  return (
    <div className="ai-tools" role="toolbar">
      {AI_TOOLS.map((id) => {
        const count = files.filter((f) => f.tools.includes(id)).length;
        const instructions = files.some((f) => f.tools.includes(id) && f.kind === 'instructions');
        const label = count ? t('ai.toolFiles', { count }) : t('ai.toolNone');
        return (
          <button
            key={id}
            type="button"
            className={`ai-tool${count ? ' on' : ''}${tool === id ? ' active' : ''}${
              count && !instructions ? ' partial' : ''
            }`}
            aria-pressed={tool === id}
            title={t('ai.toolTitle', { tool: t(`ai.tools.${id}`), files: label })}
            onClick={() => onTool(tool === id ? null : id)}
          >
            {TOOL_ICONS[id]}
            <span className="ai-tool-name">{t(`ai.tools.${id}`)}</span>
            <span className="ai-tool-count">{count || '—'}</span>
          </button>
        );
      })}
    </div>
  );
}

function FileList({
  files,
  selected,
  docs,
  onSelect,
  empty,
}: {
  files: AiFile[];
  selected: string | null;
  docs: Record<string, Doc>;
  onSelect: (rel: string) => void;
  empty: string;
}) {
  const t = useT();
  if (!files.length) return <div className="ai-list ai-list-empty faint">{empty}</div>;
  return (
    <div className="ai-list">
      {AI_KINDS.map((kind) => {
        const group = files.filter((f) => f.kind === kind);
        if (!group.length) return null;
        return (
          <section key={kind} className="ai-group">
            <h4>
              {KIND_ICONS[kind]} {t(`ai.kinds.${kind}`)}
              <span className="ai-group-count">{group.length}</span>
            </h4>
            {group.map((file) => (
              <FileRow
                key={file.path}
                file={file}
                active={file.path === selected}
                doc={docs[file.path]}
                onSelect={onSelect}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function FileRow({
  file,
  active,
  doc,
  onSelect,
}: {
  file: AiFile;
  active: boolean;
  doc: Doc | undefined;
  onSelect: (rel: string) => void;
}) {
  const t = useT();
  const fresh = !!doc?.fresh;
  const dirty = !!doc && (fresh || doc.draft !== doc.saved);
  const state = fresh ? 'new' : file.state;
  const title = file.kind === 'skill' && file.name ? file.name : baseName(file.path);
  const details = [
    file.scope && t('ai.scope', { folder: file.scope }),
    file.applyTo && t('ai.applyTo', { glob: file.applyTo }),
    file.extraFiles > 0 && t('ai.extraFiles', { count: file.extraFiles }),
  ].filter(Boolean);
  return (
    <button
      type="button"
      className={`ai-row${active ? ' active' : ''}`}
      onClick={() => onSelect(file.path)}
      title={`${file.path}\n${t('ai.readBy', { tools: file.tools.map((x) => t(`ai.tools.${x}`)).join(', ') })}`}
    >
      <span className="ai-row-main">
        <span className="ai-row-title ellipsis">{title}</span>
        {dirty && <span className="dirty-dot" aria-label={t('ai.editor.unsaved')} />}
        {state !== 'tracked' && (
          <span className={`badge ai-state ${state}`} title={t(`ai.stateTitles.${state}`)}>
            {t(`ai.states.${state}`)}
          </span>
        )}
        {file.local && (
          <span className="badge" title={t('ai.localTitle')}>
            {t('ai.local')}
          </span>
        )}
      </span>
      <span className="ai-row-path mono ellipsis">{file.path}</span>
      {(file.description || details.length > 0) && (
        <span className="ai-row-desc faint ellipsis">
          {[file.description, ...details].filter(Boolean).join(' · ')}
        </span>
      )}
      <span className="ai-row-tools" aria-hidden>
        {file.tools.map((x) => (
          <span key={x} title={t(`ai.tools.${x}`)}>
            {TOOL_ICONS[x]}
          </span>
        ))}
      </span>
    </button>
  );
}

/** Nom (et motif de fichiers) d'un nouveau fichier créé depuis un modèle. */
function CreateForm({
  template,
  onCancel,
  onCreate,
}: {
  template: AiTemplate;
  onCancel: () => void;
  onCreate: (name: string, glob: string) => void;
}) {
  const t = useT();
  const [name, setName] = useState('');
  const [glob, setGlob] = useState('');
  const slug = slugify(name);
  const submit = () => {
    if (!slug) {
      notify.info(t('ai.create.nameRequired'));
      return;
    }
    onCreate(name, glob);
  };
  return (
    <form
      className="ai-create"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <h4>{t('ai.create.title', { template: t(`ai.templates.${template.id}`) })}</h4>
      <label className="field">
        <span className="field-label">{t('ai.create.name')}</span>
        <input
          className="input"
          autoFocus
          value={name}
          placeholder={t('ai.create.namePlaceholder')}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {template.needs === 'nameAndGlob' && (
        <label className="field">
          <span className="field-label">{t('ai.create.glob')}</span>
          <input
            className="input mono"
            value={glob}
            placeholder={t('ai.create.globPlaceholder')}
            onChange={(e) => setGlob(e.target.value)}
          />
        </label>
      )}
      <p className="faint mono ai-create-path ellipsis">
        {t('ai.create.path', { path: template.path(slug || '…') })}
      </p>
      <div className="ai-create-actions">
        <button type="button" className="btn small ghost" onClick={onCancel}>
          {t('ai.create.cancel')}
        </button>
        <button type="submit" className="btn small primary" disabled={!slug}>
          {t('ai.create.create')}
        </button>
      </div>
    </form>
  );
}

function Editor({
  path,
  file,
  doc,
  mode,
  busy,
  onMode,
  onChange,
  onSave,
  onRevert,
  onDelete,
}: {
  path: string;
  file: AiFile;
  doc: Doc;
  mode: 'edit' | 'preview';
  busy: boolean;
  onMode: (mode: 'edit' | 'preview') => void;
  onChange: (draft: string) => void;
  onSave: () => void;
  onRevert: () => void;
  onDelete: () => void;
}) {
  const t = useT();
  const rules = useLinkRules(path);
  const markdown = isMarkdown(file.path);
  const dirty = !!doc.fresh || doc.draft !== doc.saved;
  const fields = frontmatterFields(file.path);
  // Astuce React : l'en-tête n'est relu que quand le texte change, pas à chaque rendu.
  const parsed = useMemo(() => parseFrontmatter(doc.draft), [doc.draft]);
  const text = useRef<HTMLTextAreaElement>(null);
  const preview = markdown && mode === 'preview';

  return (
    <div
      className="ai-editor"
      onKeyDown={(e) => {
        if (e.key === 's' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          if (dirty && !busy) onSave();
        }
      }}
    >
      <div className="ai-editor-head">
        {markdown ? <FileText size={15} /> : <FileCode2 size={15} />}
        <span className="mono ellipsis ai-editor-path" title={file.path}>
          {shortPath(file.path)}
        </span>
        <span className="grow" />
        {markdown && (
          <Segmented<'edit' | 'preview'>
            value={mode}
            onChange={onMode}
            options={[
              { value: 'edit', label: <PencilLine size={13} />, title: t('ai.editor.edit') },
              { value: 'preview', label: <Eye size={13} />, title: t('ai.editor.preview') },
            ]}
          />
        )}
        <button
          type="button"
          className="icon-btn small"
          title={t('ai.editor.revert')}
          disabled={!dirty || busy}
          onClick={onRevert}
        >
          <RotateCcw size={14} />
        </button>
        {!doc.fresh && (
          <button
            type="button"
            className="icon-btn small danger"
            title={t('ai.editor.delete')}
            disabled={busy}
            onClick={onDelete}
          >
            <Trash2 size={14} />
          </button>
        )}
        <button
          type="button"
          className="btn small primary"
          disabled={!dirty || busy}
          onClick={onSave}
        >
          {busy ? <Spinner size={12} /> : <Save size={13} />}
          {t('ai.editor.save')}
          {dirty && <span className="dirty-dot" title={t('ai.editor.unsaved')} />}
        </button>
      </div>
      {fields.length > 0 && !preview && (
        <div className="ai-fields">
          {fields.map(({ field, key }) => (
            <label key={key} className={`field ai-field ${field}`}>
              <span className="field-label">{t(`ai.fields.${field}`)}</span>
              <input
                className={`input small${field === 'applyTo' ? ' mono' : ''}`}
                value={parsed.fields[field] ?? ''}
                placeholder={t(`ai.fields.${field}Hint`)}
                onChange={(e) => onChange(setFrontmatterField(doc.draft, key, e.target.value))}
              />
            </label>
          ))}
        </div>
      )}
      {preview ? (
        <div className="ai-preview">
          {parsed.body.trim() ? (
            <Markdown source={parsed.body} rules={rules} />
          ) : (
            <span className="faint">{t('ai.editor.emptyPreview')}</span>
          )}
        </div>
      ) : (
        <textarea
          ref={text}
          className="ai-text mono"
          value={doc.draft}
          spellCheck={false}
          aria-label={t('ai.editor.label', { path: file.path })}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <div className="ai-editor-foot faint">
        <span>{t('ai.editor.lines', { count: doc.draft.split('\n').length })}</span>
        <span className="grow" />
        <span className="ellipsis">
          {t('ai.readBy', { tools: file.tools.map((x) => t(`ai.tools.${x}`)).join(', ') })}
        </span>
      </div>
    </div>
  );
}

/**
 * Skills déployées dans les dossiers de l'utilisateur depuis les sources partagées : elles
 * s'appliquent aussi dans ce dépôt, sans y figurer. Lecture seule, une ligne.
 */
function GlobalSkillsLine() {
  const t = useT();
  const [skills, setSkills] = useState<GlobalSkill[]>([]);
  useEffect(() => {
    void backend.globalSkills().then(setSkills, () => setSkills([]));
  }, []);
  if (!skills.length) return null;
  return (
    <p className="ai-global-skills faint" title={t('sources.globalSkillsHint')}>
      <Globe size={13} />
      <span className="ellipsis">
        {t('sources.globalSkills', { names: skills.map((s) => s.name).join(', ') })}
      </span>
    </p>
  );
}
