import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  Download,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Group,
  House,
  Plus,
  Search,
  Settings,
  Ungroup,
  UserRound,
  X,
} from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { openRepoFolder } from '../lib/open';
import { repoName } from '../store/recent';
import { useRepos } from '../store/repos';
import { TAB_GROUP_COLORS, dropGroup, type TabGroup } from '../store/tabGroups';
import { useTabs, type RepoTab } from '../store/tabs';
import { useUi } from '../store/ui';
import { openMenu, openMenuBelow, type MenuItem } from './Menu';

const GROUP_COLOR_NAMES: Record<string, string> = {
  grey: 'Gris',
  blue: 'Bleu',
  red: 'Rouge',
  yellow: 'Jaune',
  green: 'Vert',
  pink: 'Rose',
  purple: 'Violet',
  cyan: 'Cyan',
  orange: 'Orange',
};

/** Glisser-déposer : onglet ou groupe en cours de déplacement. */
type Drag = { kind: 'tab'; id: number } | { kind: 'group'; id: string } | null;

/**
 * Barre d'onglets : accueil, dépôts ouverts et groupes d'onglets (à la Chromium : nom,
 * couleur, repli), réordonnables par glisser-déposer.
 */
export function TabStrip() {
  const { tabs, groups, activeId, activate, close, move, moveGroup, toggleGroup } = useTabs();
  const [drag, setDrag] = useState<Drag>(null);
  const [dropBefore, setDropBefore] = useState<number | 'end' | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const open = useUi((s) => s.open);
  const setPalette = useUi((s) => s.setPalette);

  const groupOf = (id?: string) => groups.find((g) => g.id === id);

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
        title="Accueil (Ctrl+Maj+H)"
      >
        <img src="/gitsune.svg" alt="" className="tab-logo" draggable={false} />
        <House size={15} className="tab-home-icon" />
      </button>

      <div className="tabs-scroll">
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
          title="Ouvrir, cloner ou créer un dépôt"
          onClick={(e) =>
            openMenuBelow(e.currentTarget, [
              {
                label: 'Ouvrir un dépôt…',
                icon: <FolderOpen size={15} />,
                shortcut: 'Ctrl+O',
                onClick: () => void openRepoFolder(),
              },
              {
                label: 'Cloner un dépôt…',
                icon: <Download size={15} />,
                shortcut: 'Ctrl+Maj+O',
                onClick: () => open({ kind: 'clone' }),
              },
              {
                label: 'Créer un dépôt…',
                icon: <FolderPlus size={15} />,
                onClick: () => open({ kind: 'init' }),
              },
            ])
          }
        >
          <Plus size={16} />
        </button>
      </div>

      <div className="tabstrip-actions">
        <button
          type="button"
          className="palette-btn"
          onClick={() => setPalette(true)}
          title="Palette de commandes"
        >
          <Search size={14} />
          <span>Rechercher une action, une branche…</span>
          <kbd className="kbd">Ctrl K</kbd>
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Comptes et clés SSH"
          onClick={() => open({ kind: 'accounts' })}
        >
          <UserRound size={16} />
        </button>
        <button
          type="button"
          className="icon-btn"
          title="Réglages (Ctrl+,)"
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
  const info = useRepos((s) => s.repos[tab.path]?.info);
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
      title={tab.path}
    >
      <span className="tab-title">{repoName(tab.path)}</span>
      {branch && (
        <span className={`tab-branch${busy ? ' busy' : ''}`}>
          <GitBranch size={11} />
          {branch}
        </span>
      )}
      {!!info?.changes && <span className="tab-badge">{info.changes}</span>}
      <button
        type="button"
        className="tab-close"
        aria-label="Fermer l’onglet"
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
      title={group.collapsed ? `Déplier (${count} onglets)` : 'Replier le groupe'}
    >
      {editing ? (
        <input
          autoFocus
          defaultValue={group.name}
          placeholder="Nom du groupe"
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
    { label: 'Fermer', icon: <X size={15} />, shortcut: 'Ctrl+W', onClick: () => s.close(tab.id) },
    { label: 'Fermer les autres onglets', onClick: () => s.closeOthers(tab.id) },
    '-',
    !tab.groupId && {
      label: 'Nouveau groupe avec cet onglet',
      icon: <Group size={15} />,
      onClick: () => s.createGroup([tab.id]),
    },
    ...others.map((g) => ({
      label: `Ajouter au groupe « ${g.name || GROUP_COLOR_NAMES[g.color]} »`,
      icon: <span className="menu-dot" style={{ background: `var(--tg-${g.color})` }} />,
      onClick: () => {
        const last = s.tabs.findLast((t) => t.groupId === g.id);
        const after = last ? s.tabs[s.tabs.indexOf(last) + 1] : undefined;
        s.move(tab.id, after?.id ?? null, g.id);
      },
    })),
    tab.groupId && {
      label: 'Retirer du groupe',
      icon: <Ungroup size={15} />,
      onClick: () => s.move(tab.id, null, null),
    },
  ];
}

function groupMenu(group: TabGroup, rename: () => void): MenuItem[] {
  const s = useTabs.getState();
  return [
    { label: 'Renommer le groupe', onClick: rename },
    {
      label: group.collapsed ? 'Déplier' : 'Replier',
      icon: <ChevronDown size={15} />,
      onClick: () => s.toggleGroup(group.id),
    },
    '#Couleur',
    ...TAB_GROUP_COLORS.map((color) => ({
      label: GROUP_COLOR_NAMES[color],
      icon: <span className="menu-dot" style={{ background: `var(--tg-${color})` }} />,
      onClick: () => s.updateGroup(group.id, { color }),
    })),
    '-',
    {
      label: 'Dissocier les onglets',
      icon: <Ungroup size={15} />,
      onClick: () => s.ungroup(group.id),
    },
    {
      label: 'Fermer le groupe',
      icon: <X size={15} />,
      danger: true,
      onClick: () => s.closeGroup(group.id),
    },
  ];
}
