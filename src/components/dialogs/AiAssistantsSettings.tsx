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
  PackageOpen,
  PanelLeftClose,
  PanelLeftOpen,
  PencilLine,
  Plus,
  RotateCcw,
  Save,
  Settings2,
  Sparkles,
  SquareTerminal,
  Trash2,
  TriangleAlert,
  Wand2,
  Wind,
  Globe,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { create } from 'zustand';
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
import { editedBlocks } from '../../lib/managedBlocks';
import { blockKeyOf } from '../../lib/repoSources';
import { formatShortcut } from '../../lib/shortcuts';
import type {
  AiFile,
  AiFiles,
  AiKind,
  AiTool,
  GlobalSkill,
  RepoDeploymentView,
  RepoItemKind,
} from '../../lib/types';
import { deploymentId, useRepoSources } from '../../store/repoSources';
import { useRepos } from '../../store/repos';
import { attempt, notify } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';
import { openDeployments } from '../../store/deployments';
import { useTabs } from '../../store/tabs';
import { useWidthRef } from '../../hooks/useWidth';
import { PANELS, useLayout } from '../../store/layout';
import { useLinkRules } from '../LinkedText';
import { Markdown } from '../Markdown';
import { openMenuBelow, type MenuItem } from '../Menu';
import { Select, type SelectItem } from '../Select';
import { Splitter } from '../Splitter';
import { Segmented, Spinner } from '../ui';
import { DeployForm, DeploymentPane, DeploymentRow } from './RepoSourcesPanes';
import { AnimatePresence } from 'motion/react';
import { AiWritePanel } from '../AiWritePanel';
import { SpellField } from '../SpellField';
import { aiOptions, openAiSettings, useAiEnabled } from '../../store/assist';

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

/**
 * « Agrandir l'éditeur » : liste et en-têtes masqués, gardé pour la session (d'une ouverture
 * des paramètres à l'autre). Astuce React : un petit store zustand non exporté suffit pour
 * un état partagé entre montages, sans contexte ni stockage persistant.
 */
const useEditorFocus = create<{ on: boolean }>(() => ({ on: false }));
const toggleFocus = () => useEditorFocus.setState((s) => ({ on: !s.on }));
const FOCUS_COMBO = { mod: true, shift: true, key: 'F' };

/** Panneau de droite consacré aux sources partagées (détail d'un élément, déploiement). */
type SourcesPanel = { kind: 'deployment'; id: string } | { kind: 'deploy' } | null;

/** Ce qui protège un fichier : blocs gérés qu'il contient, source qui l'a déployé. */
interface Guard {
  blocks: { key: string; version: string }[];
  source: string | null;
}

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
  const [kind, setKind] = useState<AiKind | null>(null);
  // Liste des fichiers : largeur choisie au séparateur, bornée par la place (l'éditeur garde
  // au moins la moitié de la largeur).
  const [panesRef, panesWidth] = useWidthRef<HTMLDivElement>();
  const listPreferred = useLayout((s) => s.sizes.aiList);
  const listMax = panesWidth > 0 ? Math.max(PANELS.aiList.min, panesWidth / 2) : undefined;
  const listWidth = listMax === undefined ? listPreferred : Math.min(listPreferred, listMax);
  const [creating, setCreating] = useState<AiTemplate | null>(null);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [busy, setBusy] = useState(false);
  // Astuce React : l'état initial calculé par une fonction n'est évalué qu'au premier rendu.
  // Ouverte depuis le bandeau (« Voir ») : l'élément concerné est montré d'emblée.
  const [panel, setPanel] = useState<SourcesPanel>(() => {
    const id = useRepoSources.getState().reveal[path];
    return id ? { kind: 'deployment', id } : null;
  });
  const sourcesInfo = useRepoSources((s) => s.infos[path]);
  const writes = useRepoSources((s) => s.writes[path] ?? 0);
  const focusOn = useEditorFocus((s) => s.on);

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

  useEffect(() => {
    void useRepoSources.getState().load(path);
  }, [path]);

  // Fichiers écrits par une source (mise à jour, conflit résolu…) : relus, sauf brouillons.
  const seenWrites = useRef(writes);
  useEffect(() => {
    if (seenWrites.current === writes) return;
    seenWrites.current = writes;
    setDocs((d) =>
      Object.fromEntries(
        Object.entries(d).filter(([, doc]) => doc.fresh || doc.draft !== doc.saved),
      ),
    );
    void reload();
  }, [writes, reload]);

  // Plus de fichier choisi (supprimé, abandonné) : on quitte l'éditeur agrandi.
  const hadSelection = useRef(selected);
  useEffect(() => {
    if (hadSelection.current && !selected) useEditorFocus.setState({ on: false });
    hadSelection.current = selected;
  }, [selected]);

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
    setPanel(null);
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
    if (!ok) return;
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
        if (!ok) return;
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
    setPanel(null);
    setSelected(rel);
    setMode('edit');
  };

  // Astuce React : `useCallback` garde la même fonction d'un rendu à l'autre, pour que les
  // lignes en `memo` (DeploymentRow) ne se redessinent pas toutes à chaque frappe.
  const selectDeployment = useCallback((id: string) => {
    setSelected(null);
    setCreating(null);
    setPanel({ kind: 'deployment', id });
  }, []);
  // L'élément montré à l'ouverture est consommé : une prochaine ouverture repart de zéro.
  useEffect(() => {
    if (useRepoSources.getState().reveal[path])
      useRepoSources.setState(({ reveal: { [path]: _shown, ...rest } }) => ({ reveal: rest }));
  }, [path]);
  // Lien « Ouvrir dans Déploiements » d'un élément posé par une règle : la fenêtre se ferme
  // (en demandant d'abord si des fichiers ne sont pas enregistrés), la vue s'ouvre sur le dépôt.
  const goDeployments = (sourceId: string) => {
    const go = () => {
      useUi.getState().close();
      useTabs.getState().activate(null);
      openDeployments(path, { sourceId });
    };
    if (!dirty) return go();
    confirm({
      title: t('ai.confirmLeave.title'),
      message: t('ai.confirmLeave.message'),
      confirm: t('ai.confirmLeave.confirm'),
      danger: true,
      onConfirm: go,
    });
  };
  const startDeploy = () => {
    setSelected(null);
    setCreating(null);
    setPanel({ kind: 'deploy' });
  };

  /* Sources partagées : éléments déployés, et fichiers qu'ils protègent (badges, alertes). */
  const deployments = sourcesInfo?.deployments ?? EMPTY_DEPLOYMENTS;
  const offers = sourcesInfo?.offers.filter((o) => o.items.length) ?? [];
  const guards = useMemo(() => {
    const map = new Map<string, Guard>();
    const of = (rel: string) => {
      let g = map.get(rel);
      if (!g) map.set(rel, (g = { blocks: [], source: null }));
      return g;
    };
    for (const d of deployments) {
      const block = blockKeyOf(d);
      if (block) of(d.path).blocks.push({ key: block, version: d.versionLabel ?? '' });
      else for (const rel of Object.keys(d.files)) of(rel).source = d.sourceName;
    }
    return map;
  }, [deployments]);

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
          : (setCreating(template), setSelected(null), setPanel(null)),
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
      '-',
      `#${t('sources.repo.group')}`,
      {
        label: t('sources.repo.addFromSource'),
        icon: <PackageOpen size={14} />,
        disabled: !offers.length,
        onClick: startDeploy,
      },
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
        if (!ok) return;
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

  // Deux filtres croisés : chaque liste compte les fichiers retenus par l'autre.
  const ofTool = tool ? files.filter((f) => f.tools.includes(tool)) : files;
  const ofKind = kind ? files.filter((f) => f.kind === kind) : files;
  const shown = kind ? ofTool.filter((f) => f.kind === kind) : ofTool;
  const deploymentsShown = kind
    ? deployments.filter((d) => DEPLOYMENT_KINDS[d.kind] === kind)
    : deployments;
  const current = selected ? files.find((f) => f.path === selected) : undefined;
  const deployment =
    panel?.kind === 'deployment'
      ? deployments.find((d) => deploymentId(d) === panel.id)
      : undefined;
  const editorShown = !!current && !!docs[current.path] && !creating && !panel;
  const focused = focusOn && editorShown;
  const openable = new Set(files.map((f) => f.path));

  return (
    <div
      className={`ai-settings${focused ? ' editor-focus' : ''}`}
      // Éditeur agrandi : Échap le referme sans fermer la fenêtre (voir Modal).
      data-own-escape={focused || undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && focused) {
          e.preventDefault();
          e.stopPropagation();
          useEditorFocus.setState({ on: false });
        } else if (
          (e.ctrlKey || e.metaKey) &&
          e.shiftKey &&
          e.key.toLowerCase() === 'f' &&
          editorShown
        ) {
          e.preventDefault();
          e.stopPropagation();
          toggleFocus();
        }
      }}
    >
      {!focused && (
        <>
          <p className="faint ai-desc">{t('ai.desc')}</p>
          <GlobalSkillsLine />
          <div className="ai-toolbar">
            <ToolFilter files={ofKind} tool={tool} onTool={setTool} />
            <KindFilter files={ofTool} kind={kind} onKind={setKind} />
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
        </>
      )}

      {files.length === 0 && !creating && !panel && !deployments.length ? (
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
            {offers.length > 0 && (
              <button type="button" className="btn small" onClick={startDeploy}>
                <PackageOpen size={13} /> {t('sources.repo.addFromSource')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div
          className="ai-panes"
          ref={panesRef}
          // Largeur par une variable : la mise en page étroite (CSS) peut l'ignorer.
          style={{ '--ai-list-width': `${listWidth}px` } as CSSProperties}
        >
          {!focused && (
            <FileList
              files={shown}
              selected={selected}
              docs={docs}
              guards={guards}
              onSelect={select}
              deployments={deploymentsShown}
              activeDeployment={panel?.kind === 'deployment' ? panel.id : null}
              onSelectDeployment={selectDeployment}
              empty={tool || kind ? t('ai.noMatch') : t('ai.emptyTitle')}
            />
          )}
          {!focused && <Splitter panel="aiList" edge="end" max={listMax} current={listWidth} />}
          <div className="ai-pane">
            {panel?.kind === 'deploy' && sourcesInfo ? (
              <DeployForm
                path={path}
                info={sourcesInfo}
                onCancel={() => setPanel(null)}
                onDone={(id) => setPanel(id ? { kind: 'deployment', id } : null)}
              />
            ) : deployment ? (
              <DeploymentPane
                key={panel?.kind === 'deployment' ? panel.id : ''}
                path={path}
                d={deployment}
                openable={openable}
                onOpenFile={select}
                onOpenDeployments={goDeployments}
              />
            ) : creating ? (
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
                guard={guards.get(current.path) ?? null}
                mode={mode}
                busy={busy}
                focused={focused}
                onFocus={toggleFocus}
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

const EMPTY_DEPLOYMENTS: RepoDeploymentView[] = [];

/** Type de fichier d'un élément déployé (filtre par type ; les hooks n'en ont pas). */
const DEPLOYMENT_KINDS: Record<RepoItemKind, AiKind | null> = {
  skill: 'skill',
  instruction: 'instructions',
  hooks: null,
};

/** Indications ajoutées à certains modèles dans le menu « Ajouter ». */
const HINTS: Partial<Record<AiTemplate['id'], 'agents' | 'claude' | 'copilot'>> = {
  agents: 'agents',
  claude: 'claude',
  copilot: 'copilot',
};

/**
 * Assistant dont montrer les fichiers (tous par défaut), avec le nombre de fichiers que
 * chacun lit ici. Une liste plutôt que des boutons : elle tient sur la ligne des commandes,
 * quel que soit le nombre d'assistants pris en charge.
 */
function ToolFilter({
  files,
  tool,
  onTool,
}: {
  files: AiFile[];
  tool: AiTool | null;
  onTool: (tool: AiTool | null) => void;
}) {
  const t = useT();
  // Astuce React : useMemo évite de recompter les fichiers de chaque assistant à chaque rendu
  // (une frappe dans l'éditeur redessine la vue).
  const options = useMemo<SelectItem<AiTool | 'all'>[]>(
    () => [
      {
        value: 'all',
        label: t('ai.toolFilterOff'),
        icon: <Bot size={14} />,
        hint: t('ai.toolFiles', { count: files.length }),
      },
      '-',
      ...AI_TOOLS.map((id) => {
        const count = files.filter((f) => f.tools.includes(id)).length;
        return {
          value: id,
          label: t(`ai.tools.${id}`),
          icon: TOOL_ICONS[id],
          hint: count ? t('ai.toolFiles', { count }) : t('ai.toolNone'),
        };
      }),
    ],
    [files, t],
  );
  return (
    <Select
      className="ai-tool-filter"
      value={tool ?? 'all'}
      options={options}
      title={t('ai.toolFilter')}
      onChange={(value) => onTool(value === 'all' ? null : value)}
    />
  );
}

/** Type des fichiers à montrer (tous par défaut) : instructions, skills, prompts… */
function KindFilter({
  files,
  kind,
  onKind,
}: {
  files: AiFile[];
  kind: AiKind | null;
  onKind: (kind: AiKind | null) => void;
}) {
  const t = useT();
  const options = useMemo<SelectItem<AiKind | 'all'>[]>(
    () => [
      {
        value: 'all',
        label: t('ai.kindFilterOff'),
        icon: <FolderTree size={14} />,
        hint: t('ai.toolFiles', { count: files.length }),
      },
      '-',
      ...AI_KINDS.map((id) => {
        const count = files.filter((f) => f.kind === id).length;
        return {
          value: id,
          label: t(`ai.kinds.${id}`),
          icon: KIND_ICONS[id],
          hint: count ? t('ai.toolFiles', { count }) : t('ai.kindNone'),
        };
      }),
    ],
    [files, t],
  );
  return (
    <Select
      className="ai-kind-filter"
      value={kind ?? 'all'}
      options={options}
      title={t('ai.kindFilter')}
      onChange={(value) => onKind(value === 'all' ? null : value)}
    />
  );
}

function FileList({
  files,
  selected,
  docs,
  guards,
  onSelect,
  deployments,
  activeDeployment,
  onSelectDeployment,
  empty,
}: {
  files: AiFile[];
  selected: string | null;
  docs: Record<string, Doc>;
  guards: Map<string, Guard>;
  onSelect: (rel: string) => void;
  deployments: RepoDeploymentView[];
  activeDeployment: string | null;
  onSelectDeployment: (id: string) => void;
  empty: string;
}) {
  const t = useT();
  if (!files.length && !deployments.length)
    return <div className="ai-list ai-list-empty faint">{empty}</div>;
  return (
    <div className="ai-list">
      {deployments.length > 0 && (
        <section className="ai-group">
          <h4>
            <PackageOpen size={14} /> {t('sources.repo.group')}
            <span className="ai-group-count">{deployments.length}</span>
          </h4>
          {deployments.map((d) => {
            const id = deploymentId(d);
            return (
              <DeploymentRow
                key={id}
                d={d}
                active={id === activeDeployment}
                onSelect={onSelectDeployment}
              />
            );
          })}
        </section>
      )}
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
                guard={guards.get(file.path)}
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
  guard,
  onSelect,
}: {
  file: AiFile;
  active: boolean;
  doc: Doc | undefined;
  guard: Guard | undefined;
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
      {guard && <GuardBadges guard={guard} />}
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
  guard,
  mode,
  busy,
  focused,
  onFocus,
  onMode,
  onChange,
  onSave,
  onRevert,
  onDelete,
}: {
  path: string;
  file: AiFile;
  doc: Doc;
  guard: Guard | null;
  mode: 'edit' | 'preview';
  busy: boolean;
  /** Éditeur agrandi (liste et en-têtes masqués). */
  focused: boolean;
  onFocus: () => void;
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
  const preview = markdown && mode === 'preview';
  // Aide IA : ouverte pour ce fichier (un autre fichier la referme, et interrompt la
  // rédaction en cours avec le démontage du panneau).
  const aiEnabled = useAiEnabled();
  const [aiFor, setAiFor] = useState<string | null>(null);
  const [aiRunning, setAiRunning] = useState(false);
  const aiKind = file.kind === 'settings' ? null : file.kind;
  const aiOpen = aiEnabled && !!aiKind && aiFor === file.path;
  // Correcteur : textes Markdown de taille raisonnable (le calque suit tout le texte).
  const spell = markdown && doc.draft.length < 100_000;
  // Blocs gérés modifiés dans le brouillon : relu seulement quand le texte change.
  const touched = useMemo(() => {
    if (!guard?.blocks.length || doc.draft === doc.saved) return [];
    const managed = new Set(guard.blocks.map((b) => b.key));
    return editedBlocks(doc.saved, doc.draft).filter((key) => managed.has(key));
  }, [guard, doc.saved, doc.draft]);
  const warning = touched.length
    ? t('sources.repo.editBlockWarning', { keys: touched.join(', ') })
    : guard?.source && dirty
      ? t('sources.repo.editFileWarning', { name: guard.source })
      : null;
  const focusLabel = `${t(focused ? 'ai.editor.focusOff' : 'ai.editor.focusOn')} (${formatShortcut(FOCUS_COMBO, t)})`;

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
        {aiEnabled && aiKind && !aiOpen && (
          <button
            type="button"
            className="btn small ghost hook-ai-open"
            onClick={() => {
              onMode('edit');
              setAiFor(file.path);
            }}
          >
            <Sparkles size={14} /> {t('assist.doc.open')}
          </button>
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
          className={`icon-btn small${focused ? ' active' : ''}`}
          title={focusLabel}
          aria-label={focusLabel}
          aria-pressed={focused}
          onClick={onFocus}
        >
          {focused ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
        </button>
        <button
          type="button"
          className="btn small primary"
          disabled={!dirty || busy || aiRunning}
          onClick={onSave}
        >
          {busy ? <Spinner size={12} /> : <Save size={13} />}
          {t('ai.editor.save')}
          {dirty && <span className="dirty-dot" title={t('ai.editor.unsaved')} />}
        </button>
      </div>
      {guard && !warning && (
        <div className="ai-editor-guard">
          <GuardBadges guard={guard} />
        </div>
      )}
      {warning && (
        <div className="ai-editor-warning" role="status">
          <TriangleAlert size={14} />
          <span>{warning}</span>
        </div>
      )}
      <AnimatePresence initial={false}>
        {aiOpen && aiKind && (
          <div className="ai-editor-assist" key={file.path}>
            <AiWritePanel
              texts={{
                title: t(aiKind === 'skill' ? 'assist.doc.skillTitle' : 'assist.doc.fileTitle'),
                placeholder: t(
                  aiKind === 'skill' ? 'assist.doc.skillPlaceholder' : 'assist.doc.filePlaceholder',
                ),
                desc: t('assist.doc.desc'),
                proposed: t('assist.doc.proposed'),
                undo: t('assist.doc.undo'),
                failed: t('assist.doc.failed'),
              }}
              current={doc.draft}
              write={(opId, instruction, content) =>
                backend.aiAssistantFile(
                  {
                    ...aiOptions(),
                    kind: aiKind,
                    path: file.path,
                    tools: file.tools.map((x) => t(`ai.tools.${x}`)),
                    content,
                    instruction,
                  },
                  opId,
                )
              }
              onText={onChange}
              onRunning={setAiRunning}
              onOpenSettings={openAiSettings}
              onClose={() => setAiFor(null)}
            />
          </div>
        )}
      </AnimatePresence>
      {fields.length > 0 && !preview && (
        <div className="ai-fields">
          {fields.map(({ field, key }) => (
            <label key={key} className={`field ai-field ${field}`}>
              <span className="field-label">{t(`ai.fields.${field}`)}</span>
              {field === 'description' && !aiRunning ? (
                <SpellField
                  className="input small"
                  value={parsed.fields[field] ?? ''}
                  placeholder={t(`ai.fields.${field}Hint`)}
                  onChange={(value) => onChange(setFrontmatterField(doc.draft, key, value))}
                />
              ) : (
                <input
                  className={`input small${field === 'applyTo' ? ' mono' : ''}`}
                  value={parsed.fields[field] ?? ''}
                  placeholder={t(`ai.fields.${field}Hint`)}
                  readOnly={aiRunning}
                  onChange={(e) => onChange(setFrontmatterField(doc.draft, key, e.target.value))}
                />
              )}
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
      ) : spell && !aiRunning ? (
        <SpellField
          multiline
          className="ai-text mono"
          value={doc.draft}
          // En-tête YAML (`name:`, `applyTo:`…) : pas vérifié, ses champs le sont à part.
          ignoreBefore={doc.draft.length - parsed.body.length}
          onChange={onChange}
        />
      ) : (
        <textarea
          className="ai-text mono"
          value={doc.draft}
          spellCheck={false}
          readOnly={aiRunning}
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

/** Badges d'un fichier protégé : « bloc géré : equipe/conventions v1.4 », source d'une skill. */
function GuardBadges({ guard }: { guard: Guard }) {
  const t = useT();
  return (
    <span className="ai-guards">
      {guard.blocks.map((b) => (
        <span key={b.key} className="badge ai-managed" title={t('sources.repo.blockTitle')}>
          <PackageOpen size={11} />
          <span className="ellipsis">
            {t('sources.repo.blockBadge', { key: b.key, version: b.version })}
          </span>
        </span>
      ))}
      {guard.source && (
        <span
          className="badge ai-managed"
          title={t('sources.repo.fileTitle', { name: guard.source })}
        >
          <PackageOpen size={11} />
          <span className="ellipsis">{guard.source}</span>
        </span>
      )}
    </span>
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
