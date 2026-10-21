import { AnimatePresence, motion } from 'motion/react';
import {
  Archive,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronRight,
  Cloud,
  Folder,
  GitBranch,
  GitPullRequest,
  Monitor,
  Plus,
  Search,
  Tag,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { git } from '../../lib/actions';
import type { RefInfo, StashInfo } from '../../lib/types';
import { useRepo, useRepos } from '../../store/repos';
import { useUi } from '../../store/ui';
import { openMenu } from '../Menu';
import { refMenu } from './refMenu';

interface TreeNode {
  name: string;
  key: string;
  ref?: RefInfo;
  children: TreeNode[];
}

/** Arbre des branches d'après les « / » de leur nom (feature/x, feature/y → dossier feature). */
function buildTree(refs: RefInfo[], strip = 0): TreeNode[] {
  const root: TreeNode = { name: '', key: '', children: [] };
  for (const ref of refs) {
    const parts = ref.shorthand.split('/').slice(strip);
    let node = root;
    parts.forEach((part, i) => {
      const key = parts.slice(0, i + 1).join('/');
      const leaf = i === parts.length - 1;
      let child = node.children.find(
        (c) => c.name === part && !!c.ref === leaf && (leaf || !c.ref),
      );
      if (!child) {
        child = { name: part, key, children: [], ref: leaf ? ref : undefined };
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .sort((a, b) => Number(!!a.ref) - Number(!!b.ref) || a.name.localeCompare(b.name))
      .map((n) => ({ ...n, children: sort(n.children) }));
  return sort(root.children);
}

/** Panneau gauche : branches locales, remotes, tags, remises, pull requests. */
export function Sidebar({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  const repo = useRepo(path);
  const [filter, setFilter] = useState('');
  const refs = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return (repo?.refs ?? []).filter((r) => !q || r.shorthand.toLowerCase().includes(q));
  }, [repo?.refs, filter]);
  if (!repo?.info) return null;

  const locals = refs.filter((r) => r.kind === 'local');
  const remoteRefs = refs.filter((r) => r.kind === 'remote' && !r.shorthand.endsWith('/HEAD'));
  const tags = refs.filter((r) => r.kind === 'tag');
  const remotes = repo.info.remotes.map((r) => r.name);
  const prs = repo.prs?.items ?? [];
  const forced = filter.trim().length > 0;

  const select = (id: string) => {
    useRepos.getState().select(path, { kind: 'commit', id });
    onNavigate?.();
  };

  return (
    <div className="sidebar">
      <div className="sidebar-filter">
        <Search size={14} />
        <input
          className="sidebar-filter-input"
          placeholder="Filtrer les branches et tags"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setFilter('')}
        />
      </div>
      <div className="sidebar-scroll">
        <Section
          id="local"
          title="Branches locales"
          icon={<Monitor size={14} />}
          count={locals.length}
          forced={forced}
          action={{
            icon: <Plus size={14} />,
            title: 'Nouvelle branche',
            onClick: () =>
              useUi.getState().open({
                kind: 'branch',
                path,
                from: repo.info!.head.commit ?? 'HEAD',
                fromLabel: repo.info!.head.branch ?? 'HEAD',
              }),
          }}
        >
          <Tree nodes={buildTree(locals)} path={path} onSelect={select} forced={forced} />
        </Section>

        <Section
          id="remote"
          title="Remotes"
          icon={<Cloud size={14} />}
          count={remoteRefs.length}
          forced={forced}
          action={{
            icon: <Plus size={14} />,
            title: 'Ajouter un remote',
            onClick: () => useUi.getState().open({ kind: 'remote', path }),
          }}
        >
          {remotes.map((remote) => (
            <Folderish
              key={remote}
              name={remote}
              icon={<Cloud size={13} />}
              depth={0}
              forced={forced}
              defaultOpen={remote === 'origin'}
            >
              <Tree
                nodes={buildTree(
                  remoteRefs.filter((r) => r.shorthand.startsWith(`${remote}/`)),
                  1,
                )}
                path={path}
                onSelect={select}
                depth={1}
                forced={forced}
              />
            </Folderish>
          ))}
        </Section>

        {prs.length > 0 && (
          <Section
            id="prs"
            title="Pull requests"
            icon={<GitPullRequest size={14} />}
            count={prs.length}
            forced={false}
          >
            {prs.slice(0, 12).map((pr) => (
              <button
                key={pr.id}
                type="button"
                className="side-item"
                style={{ paddingLeft: 26 }}
                title={pr.title}
                onClick={() => {
                  useRepos.getState().setView(path, { kind: 'prs' });
                  onNavigate?.();
                }}
              >
                <span className={`pr-dot ${pr.review}`} />
                <span className="side-label">
                  <span className="faint">#{pr.number}</span> {pr.title}
                </span>
              </button>
            ))}
          </Section>
        )}

        <Section
          id="tags"
          title="Tags"
          icon={<Tag size={14} />}
          count={tags.length}
          forced={forced}
          defaultOpen={false}
        >
          {tags
            .slice()
            .reverse()
            .map((ref) => (
              <RefItem
                key={ref.name}
                refInfo={ref}
                label={ref.shorthand}
                path={path}
                depth={0}
                onSelect={select}
              />
            ))}
        </Section>

        <Section
          id="stashes"
          title="Remises"
          icon={<Archive size={14} />}
          count={repo.stashes.length}
          forced={false}
        >
          {repo.stashes.map((stash) => (
            <StashItem key={stash.id} stash={stash} path={path} onSelect={select} />
          ))}
        </Section>
      </div>
    </div>
  );
}

// Sections repliées, mémorisées pour toute la session (tous dépôts confondus).
const closedSections = new Set<string>(['tags']);

function Section({
  id,
  title,
  icon,
  count,
  children,
  forced,
  defaultOpen = true,
  action,
}: {
  id: string;
  title: string;
  icon: ReactNode;
  count: number;
  children: ReactNode;
  forced: boolean;
  defaultOpen?: boolean;
  action?: { icon: ReactNode; title: string; onClick: () => void };
}) {
  const [open, setOpen] = useState(() =>
    defaultOpen ? !closedSections.has(id) : closedSections.has(`+${id}`),
  );
  const shown = open || (forced && count > 0);
  const toggle = () => {
    setOpen(!open);
    if (defaultOpen) {
      if (open) closedSections.add(id);
      else closedSections.delete(id);
    } else if (open) closedSections.delete(`+${id}`);
    else closedSections.add(`+${id}`);
  };
  return (
    <div className="side-section">
      <div className="side-header" onClick={toggle}>
        <ChevronRight size={13} className={`chevron${shown ? ' open' : ''}`} />
        {icon}
        <span className="side-title">{title}</span>
        <span className="side-count">{count}</span>
        {action && (
          <button
            type="button"
            className="icon-btn small side-action"
            title={action.title}
            onClick={(e) => {
              e.stopPropagation();
              action.onClick();
            }}
          >
            {action.icon}
          </button>
        )}
      </div>
      <AnimatePresence initial={false}>
        {shown && (
          <motion.div
            className="side-content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Tree({
  nodes,
  path,
  onSelect,
  depth = 0,
  forced,
}: {
  nodes: TreeNode[];
  path: string;
  onSelect: (id: string) => void;
  depth?: number;
  forced: boolean;
}) {
  return (
    <>
      {nodes.map((node) =>
        node.ref ? (
          <RefItem
            key={node.key}
            refInfo={node.ref}
            label={node.name}
            path={path}
            depth={depth}
            onSelect={onSelect}
          />
        ) : (
          <Folderish
            key={node.key}
            name={node.name}
            icon={<Folder size={13} />}
            depth={depth}
            forced={forced}
          >
            <Tree
              nodes={node.children}
              path={path}
              onSelect={onSelect}
              depth={depth + 1}
              forced={forced}
            />
          </Folderish>
        ),
      )}
    </>
  );
}

function Folderish({
  name,
  icon,
  depth,
  forced,
  defaultOpen = true,
  children,
}: {
  name: string;
  icon: ReactNode;
  depth: number;
  forced: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const shown = open || forced;
  return (
    <>
      <button
        type="button"
        className="side-item folder"
        style={{ paddingLeft: 12 + depth * 14 }}
        onClick={() => setOpen(!open)}
      >
        <ChevronRight size={12} className={`chevron${shown ? ' open' : ''}`} />
        {icon}
        <span className="side-label">{name}</span>
      </button>
      {shown && children}
    </>
  );
}

function RefItem({
  refInfo: ref,
  label,
  path,
  depth,
  onSelect,
}: {
  refInfo: RefInfo;
  label: string;
  path: string;
  depth: number;
  onSelect: (id: string) => void;
}) {
  const selected = useRepos((s) => {
    const sel = s.repos[path]?.selection;
    return sel?.kind === 'commit' && sel.id === ref.target;
  });
  const icon =
    ref.kind === 'tag' ? (
      <Tag size={13} />
    ) : ref.isHead ? (
      <Check size={13} />
    ) : (
      <GitBranch size={13} />
    );
  return (
    <button
      type="button"
      className={`side-item${ref.isHead ? ' head' : ''}${selected ? ' selected' : ''}`}
      style={{ paddingLeft: 26 + depth * 14 }}
      title={`${ref.shorthand}${ref.upstream ? ` → ${ref.upstream}` : ''}\nDouble-clic : extraire`}
      onClick={() => onSelect(ref.target)}
      onDoubleClick={() => void git.checkoutRef(path, ref)}
      onContextMenu={(e) => openMenu(e, refMenu(path, ref))}
    >
      <span className="side-icon">{icon}</span>
      <span className="side-label">{label}</span>
      {ref.ahead > 0 && (
        <span className="side-track" title={`${ref.ahead} commit(s) à pousser`}>
          <ArrowUp size={11} />
          {ref.ahead}
        </span>
      )}
      {ref.behind > 0 && (
        <span className="side-track" title={`${ref.behind} commit(s) à tirer`}>
          <ArrowDown size={11} />
          {ref.behind}
        </span>
      )}
    </button>
  );
}

function StashItem({
  stash,
  path,
  onSelect,
}: {
  stash: StashInfo;
  path: string;
  onSelect: (id: string) => void;
}) {
  return (
    <button
      type="button"
      className="side-item"
      style={{ paddingLeft: 26 }}
      title={`${stash.message}\nDouble-clic : appliquer`}
      onClick={() => onSelect(stash.id)}
      onDoubleClick={() => void git.stashApply(path, stash.index, false)}
      onContextMenu={(e) =>
        openMenu(e, [
          { label: 'Appliquer', onClick: () => void git.stashApply(path, stash.index, false) },
          {
            label: 'Appliquer et supprimer (pop)',
            onClick: () => void git.stashApply(path, stash.index, true),
          },
          '-',
          {
            label: 'Supprimer',
            icon: <Trash2 size={15} />,
            danger: true,
            onClick: () => git.stashDrop(path, stash.index, stash.message),
          },
        ])
      }
    >
      <span className="side-icon">
        <Archive size={13} />
      </span>
      <span className="side-label">{stash.message}</span>
    </button>
  );
}
