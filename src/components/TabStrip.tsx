import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Download,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Group,
  House,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Ungroup,
  UserRound,
  X,
} from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { openRepoFolder } from '../lib/open';
import { repoName } from '../store/recent';
import { t, useT } from '../i18n';
import type { RepoInfo } from '../lib/types';
import { useTabInfo, useTabMonitor, useTabStatus } from '../store/tabStatus';
import { useRepos } from '../store/repos';
import { relativeTime } from '../lib/format';
import { TAB_GROUP_COLORS, dropGroup, type TabGroup, type TabGroupColor } from '../store/tabGroups';
import { useTabs, type RepoTab } from '../store/tabs';
import { useUi } from '../store/ui';
import { openMenu, type MenuItem } from './Menu';
import { formatShortcut } from '../lib/shortcuts';

/** Raccourci affiché selon le système (« ⌘⇧O » sur macOS, « Ctrl+Maj+O » ailleurs). */
const keys = (key: string, shift = false) => formatShortcut({ mod: true, shift, key }, t);

const colorName = (color: TabGroupColor) => t(`app.groups.colors.${color}`);

/** Ouvre (ou ferme) l'ouverture rapide sous le bouton « + ». */
export function toggleQuickOpen(button?: Element | null) {
  const ui = useUi.getState();
  if (ui.quickOpen) return ui.setQuickOpen(null);
  const rect = (button ?? document.querySelector('.tab-new'))?.getBoundingClientRect();
  ui.setQuickOpen({ x: rect?.left ?? 80, y: (rect?.bottom ?? 40) + 6 });
}

/** Glisser-déposer : onglet ou groupe en cours de déplacement. */
type Drag = { kind: 'tab'; id: number } | { kind: 'group'; id: string } | null;

/**
 * Barre d'onglets : accueil, dépôts ouverts et groupes d'onglets (à la Chromium : nom,
 * couleur, repli), réordonnables par glisser-déposer.
 */
export function TabStrip() {
  const t = useT();
  const { tabs, groups, activeId, activate, close, move, moveGroup, toggleGroup } = useTabs();
  const [drag, setDrag] = useState<Drag>(null);
  const [dropBefore, setDropBefore] = useState<number | 'end' | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const open = useUi((s) => s.open);
  const setPalette = useUi((s) => s.setPalette);

  const groupOf = (id?: string) => groups.find((g) => g.id === id);
  // Onglets inactifs : état et fetch en arrière-plan, pour les badges.
  useTabMonitor(
    tabs.map((tab) => tab.path),
    tabs.find((tab) => tab.id === activeId)?.path ?? null,
  );

  const onDrop = (beforeId: number | null, chipOf?: string) => {
    if (drag?.kind === 'tab') {
      const dragged = tabs.find((t) => t.id === drag.id);
      if (dragged) {
        const rest = tabs.filter((t) => t.id !== drag.id);
        const index = beforeId === null ? rest.length : rest.findIndex((t) => t.id === beforeId);
        const groupId = dropGroup(dragged, rest[index - 1], rest[index], groups, chipOf);
        move(drag.id, beforeId, groupId);
      }
    } else if (drag?.kind === 'group') {
      moveGroup(drag.id, beforeId);
    }
    setDrag(null);
    setDropBefore(null);
  };

  const dragOver = (e: DragEvent, target: number | 'end') => {
    if (!drag) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDropBefore(target);
  };

  const items: (
    { kind: 'tab'; tab: RepoTab } | { kind: 'chip'; group: TabGroup; before: number }
  )[] = [];
  tabs.forEach((tab, i) => {
    const group = groupOf(tab.groupId);
    if (group && tabs[i - 1]?.groupId !== tab.groupId)
      items.push({ kind: 'chip', group, before: tab.id });
    if (!group?.collapsed) items.push({ kind: 'tab', tab });
  });

  return (
    <div className="tabstrip" onDragEnd={() => (setDrag(null), setDropBefore(null))}>
      <button
        type="button"
        className={`tab tab-home${activeId === null ? ' active' : ''}`}
        onClick={() => activate(null)}
        title={`${t('app.tabs.home')} (${keys('H', true)})`}
      >
        <img src="/gitsune.svg" alt="" className="tab-logo" draggable={false} />
        <House size={15} className="tab-home-icon" />
      </button>

      <div
        className="tabs-scroll"
        onContextMenu={(e) => {
          // Clic droit dans l'espace libre de la barre (pas sur un onglet).
          if (
            e.target !== e.currentTarget &&
            !(e.target as Element).classList.contains('tab-drop-end')
          )
            return;
          const s = useTabs.getState();
          openMenu(e, [
            {
              label: t('app.tabs.openRepo'),
              icon: <FolderOpen size={15} />,
              shortcut: keys('O'),
              onClick: () => void openRepoFolder(),
            },
            {
              label: t('app.tabs.cloneRepo'),
              icon: <Download size={15} />,
              shortcut: keys('O', true),
              onClick: () => open({ kind: 'clone' }),
            },
            {
              label: t('app.tabs.createRepo'),
              icon: <FolderPlus size={15} />,
              onClick: () => open({ kind: 'init' }),
            },
            s.groups.length > 0 && '-',
            s.groups.some((g) => !g.collapsed) && {
              label: t('app.tabs.collapseGroups'),
              onClick: () => s.groups.forEach((g) => !g.collapsed && s.toggleGroup(g.id)),
            },
            s.groups.some((g) => g.collapsed) && {
              label: t('app.tabs.expandGroups'),
              onClick: () => s.groups.forEach((g) => g.collapsed && s.toggleGroup(g.id)),
            },
            s.tabs.length > 0 && '-',
            s.tabs.length > 0 && {
              label: t('app.tabs.closeAll'),
              icon: <X size={15} />,
              danger: true,
              onClick: () => s.tabs.forEach((tab) => useTabs.getState().close(tab.id)),
            },
          ]);
        }}
      >
        <AnimatePresence initial={false}>
          {items.map((item) =>
            item.kind === 'chip' ? (
              <GroupChip
                key={`g-${item.group.id}`}
                group={item.group}
                editing={editing === item.group.id}
                onEditDone={() => setEditing(null)}
                dropTarget={dropBefore === item.before}
                onToggle={() => toggleGroup(item.group.id)}
                onMenu={(e) =>
                  openMenu(
                    e,
                    groupMenu(item.group, () => setEditing(item.group.id)),
                  )
                }
                onDragStart={() => setDrag({ kind: 'group', id: item.group.id })}
                onDragOver={(e) => dragOver(e, item.before)}
                onDrop={() => onDrop(item.before, item.group.id)}
              />
            ) : (
              <RepoTabButton
                key={item.tab.id}
                tab={item.tab}
                group={groupOf(item.tab.groupId)}
                active={item.tab.id === activeId}
                dropTarget={dropBefore === item.tab.id}
                onClick={() => activate(item.tab.id)}
                onClose={() => close(item.tab.id)}
                onMenu={(e) => openMenu(e, tabMenu(item.tab))}
                onDragStart={() => setDrag({ kind: 'tab', id: item.tab.id })}
                onDragOver={(e) => dragOver(e, item.tab.id)}
                onDrop={() => onDrop(item.tab.id)}
              />
            ),
          )}
        </AnimatePresence>
        <div
          className={`tab-drop-end${dropBefore === 'end' ? ' drop' : ''}`}
          onDragOver={(e) => dragOver(e, 'end')}
          onDrop={() => onDrop(null)}
        />
        <button
          type="button"
          className="icon-btn tab-new"
          title={`${t('app.tabs.newRepo')} (${keys('T')})`}
          onClick={(e) => toggleQuickOpen(e.currentTarget)}
        >
          <Plus size={16} />
        </button>
      </div>

      <div className="tabstrip-actions">
        <button
          type="button"
          className="palette-btn"
          onClick={() => setPalette(true)}
          title={t('app.tabs.palette')}
        >
          <Search size={14} />
          <span>{t('app.tabs.search')}</span>
          <kbd className="kbd">{formatShortcut({ mod: true, key: 'K' }, t)}</kbd>
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t('app.tabs.accounts')}
          onClick={() => open({ kind: 'accounts' })}
        >
          <UserRound size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={`${t('app.tabs.settings')} (${keys(',')})`}
          onClick={() => open({ kind: 'settings' })}
        >
          <Settings size={16} />
        </button>
      </div>
    </div>
  );
}

function RepoTabButton({
  tab,
  group,
  active,
  dropTarget,
  onClick,
  onClose,
  onMenu,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  tab: RepoTab;
  group?: TabGroup;
  active: boolean;
  dropTarget: boolean;
  onClick: () => void;
  onClose: () => void;
  onMenu: (e: React.MouseEvent) => void;
  onDragStart: () => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: () => void;
}) {
  const t = useT();
  const info = useTabInfo(tab.path, active);
  const fetching = useTabStatus((s) => !!s.fetching[tab.path]);
  const fetchedAt = useTabStatus((s) => s.fetchedAt[tab.path]);
  const repoFetchedAt = useRepos((s) => s.repos[tab.path]?.lastFetch);
  const lastFetch = Math.max(fetchedAt ?? 0, repoFetchedAt ?? 0);
  const tabTitle = [
    tab.path,
    fetching
      ? t('app.tabs.fetching')
      : lastFetch > 0 && t('app.tabs.lastFetch', { time: relativeTime(lastFetch / 1000) }),
  ]
    .filter(Boolean)
    .join('\n');
  const branch = info?.head.branch ?? (info?.head.commit ? info.head.commit.slice(0, 7) : null);
  const busy = info && info.state !== 'clean';
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, width: 0 }}
      animate={{ opacity: 1, width: 'auto' }}
      exit={{ opacity: 0, width: 0 }}
      transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
      className={`tab${active ? ' active' : ''}${dropTarget ? ' drop' : ''}${group ? ' grouped' : ''}`}
      style={group ? ({ '--group': `var(--tg-${group.color})` } as React.CSSProperties) : undefined}
      draggable
      onDragStart={(e) => {
        (e as unknown as DragEvent).dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={onClick}
      onAuxClick={(e) => e.button === 1 && onClose()}
      onContextMenu={onMenu}
      title={tabTitle}
    >
      <span className="tab-title">{repoName(tab.path)}</span>
      {branch && (
        <span className={`tab-branch${busy ? ' busy' : ''}`}>
          <GitBranch size={11} />
          {branch}
        </span>
      )}
      {fetching && (
        <RefreshCw size={11} className="tab-fetching" aria-label={t('app.tabs.fetching')} />
      )}
      <TabSync info={info} />
      <button
        type="button"
        className="tab-close"
        aria-label={t('app.tabs.closeTab')}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        <X size={13} />
      </button>
    </motion.div>
  );
}

/**
 * Badges d'un onglet : commits à tirer (↓), à pousser (↑), modifications non commitées et
 * conflits. Astuce React : `AnimatePresence` anime l'apparition et la disparition de chaque
 * badge (après un fetch en arrière-plan, l'onglet signale qu'un pull attend).
 */
function TabSync({ info }: { info: RepoInfo | undefined }) {
  const t = useT();
  if (!info) return null;
  const { ahead, behind } = info.head;
  const badges = [
    behind > 0 && {
      key: 'behind',
      className: 'tab-sync behind',
      title: t('app.tabs.behind', { count: behind }),
      content: (
        <>
          <ArrowDown size={10} strokeWidth={2.6} />
          {behind}
        </>
      ),
    },
    ahead > 0 && {
      key: 'ahead',
      className: 'tab-sync ahead',
      title: t('app.tabs.ahead', { count: ahead }),
      content: (
        <>
          <ArrowUp size={10} strokeWidth={2.6} />
          {ahead}
        </>
      ),
    },
    info.conflicts > 0 && {
      key: 'conflicts',
      className: 'tab-badge conflicts',
      title: t('app.tabs.conflicts', { count: info.conflicts }),
      content: info.conflicts,
    },
    info.conflicts === 0 &&
      info.changes > 0 && {
        key: 'changes',
        className: 'tab-badge',
        title: t('app.tabs.changes', { count: info.changes }),
        content: info.changes,
      },
  ].filter((b) => !!b);
  return (
    <AnimatePresence initial={false}>
      {badges.map((b) => (
        <motion.span
          key={b.key}
          className={b.className}
          title={b.title}
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.6 }}
          transition={{ type: 'spring', stiffness: 500, damping: 28 }}
        >
          {b.content}
        </motion.span>
      ))}
    </AnimatePresence>
  );
}

function GroupChip({
  group,
  editing,
  onEditDone,
  dropTarget,
  onToggle,
  onMenu,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  group: TabGroup;
  editing: boolean;
  onEditDone: () => void;
  dropTarget: boolean;
  onToggle: () => void;
  onMenu: (e: React.MouseEvent) => void;
  onDragStart: () => void;
  onDragOver: (e: DragEvent) => void;
  onDrop: () => void;
}) {
  const t = useT();
  const updateGroup = useTabs((s) => s.updateGroup);
  const count = useTabs((s) => s.tabs.filter((t) => t.groupId === group.id).length);
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.8 }}
      className={`group-chip${group.collapsed ? ' collapsed' : ''}${dropTarget ? ' drop' : ''}`}
      style={{ '--group': `var(--tg-${group.color})` } as React.CSSProperties}
      draggable={!editing}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={() => !editing && onToggle()}
      onContextMenu={onMenu}
      title={
        group.collapsed ? t('app.groups.expandCount', { count }) : t('app.groups.collapseGroup')
      }
    >
      {editing ? (
        <input
          autoFocus
          defaultValue={group.name}
          placeholder={t('app.groups.namePlaceholder')}
          onClick={(e) => e.stopPropagation()}
          onBlur={(e) => {
            updateGroup(group.id, { name: e.target.value.trim() });
            onEditDone();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') (e.target as HTMLInputElement).blur();
          }}
        />
      ) : (
        <span>{group.name || (group.collapsed ? count : '')}</span>
      )}
      {group.collapsed && group.name && <span className="group-count">{count}</span>}
    </motion.div>
  );
}

function tabMenu(tab: RepoTab): MenuItem[] {
  const s = useTabs.getState();
  const others = s.groups.filter((g) => g.id !== tab.groupId);
  return [
    {
      label: t('app.tabs.close'),
      icon: <X size={15} />,
      shortcut: keys('W'),
      onClick: () => s.close(tab.id),
    },
    { label: t('app.tabs.closeOthers'), onClick: () => s.closeOthers(tab.id) },
    '-',
    !tab.groupId && {
      label: t('app.tabs.newGroup'),
      icon: <Group size={15} />,
      onClick: () => s.createGroup([tab.id]),
    },
    ...others.map((g) => ({
      label: t('app.tabs.addToGroup', { name: g.name || colorName(g.color) }),
      icon: <span className="menu-dot" style={{ background: `var(--tg-${g.color})` }} />,
      onClick: () => {
        const last = s.tabs.findLast((t) => t.groupId === g.id);
        const after = last ? s.tabs[s.tabs.indexOf(last) + 1] : undefined;
        s.move(tab.id, after?.id ?? null, g.id);
      },
    })),
    tab.groupId && {
      label: t('app.tabs.removeFromGroup'),
      icon: <Ungroup size={15} />,
      onClick: () => s.move(tab.id, null, null),
    },
  ];
}

function groupMenu(group: TabGroup, rename: () => void): MenuItem[] {
  const s = useTabs.getState();
  return [
    { label: t('app.groups.rename'), onClick: rename },
    {
      label: group.collapsed ? t('app.groups.expand') : t('app.groups.collapse'),
      icon: <ChevronDown size={15} />,
      onClick: () => s.toggleGroup(group.id),
    },
    `#${t('app.groups.color')}`,
    ...TAB_GROUP_COLORS.map((color) => ({
      label: colorName(color),
      icon: <span className="menu-dot" style={{ background: `var(--tg-${color})` }} />,
      onClick: () => s.updateGroup(group.id, { color }),
    })),
    '-',
    {
      label: t('app.groups.ungroup'),
      icon: <Ungroup size={15} />,
      onClick: () => s.ungroup(group.id),
    },
    {
      label: t('app.groups.close'),
      icon: <X size={15} />,
      danger: true,
      onClick: () => s.closeGroup(group.id),
    },
  ];
}
