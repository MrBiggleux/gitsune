import { AnimatePresence, motion, type MotionStyle } from 'motion/react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  CircleHelp,
  Download,
  FolderOpen,
  FolderPlus,
  GitBranch,
  House,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Ungroup,
  UserRound,
  X,
  Pencil,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
} from 'lucide-react';
import { useEffect, useRef, useState, type HTMLAttributes } from 'react';
import { git } from '../lib/actions';
import { openRepoFolder } from '../lib/open';
import { isWheelNotch, wheelToHorizontal } from '../lib/wheel';
import { repoName } from '../store/recent';
import { t, useT } from '../i18n';
import type { RepoInfo } from '../lib/types';
import { useTabInfo, useTabMonitor, useTabStatus } from '../store/tabStatus';
import { useRepos } from '../store/repos';
import { relativeTime } from '../lib/format';
import { TAB_GROUP_COLORS, dropGroup, type TabGroup, type TabGroupColor } from '../store/tabGroups';
import { useTabName, useTabs, type RepoTab } from '../store/tabs';
import { useLayout } from '../store/layout';
import { useSettings } from '../store/settings';
import { useUi } from '../store/ui';
import { openMenu, type MenuItem } from './Menu';
import { NotificationCenter } from './NotificationCenter';
import { UpdateBadge } from './UpdateBadge';
import { SourcesReviewBadge } from './SourcesReviewBadge';
import { GoneMark } from './repo/GoneMark';
import { RepoIconGlyph } from './RepoIcon';
import { useRepoIcon } from '../store/repoIcons';
import { labelSubmenu } from './RepoLabels';
import { gitMenuItems, openRepoInfo, placeMenuItems, tabGroupMenuItems } from './repoMenu';
import { closeGroupEditor, openGroupEditor, useGroupEditor } from '../store/groupEditor';
import { formatShortcut, shortcutText } from '../lib/shortcuts';
import { useHelp } from '../store/help';

/** Raccourci affiché selon le système (« ⌘⇧O » sur macOS, « Ctrl+Maj+O » ailleurs). */
const keys = (key: string, shift = false) => formatShortcut({ mod: true, shift, key }, t);

const colorName = (color: TabGroupColor) => t(`app.groups.colors.${color}`);

/** Ouvre (ou ferme) l'ouverture rapide sous le bouton « + ». */
export function toggleQuickOpen(button?: Element | null) {
  const ui = useUi.getState();
  if (ui.quickOpen) return ui.setQuickOpen(null);
  const anchor = button ?? document.querySelector('.tab-new');
  const rect = anchor?.getBoundingClientRect();
  // Onglets sur le côté : à droite du bouton, gardé dans la hauteur de la fenêtre.
  if (rect && anchor?.closest('.tabstrip.vertical')) {
    const y = Math.max(8, Math.min(rect.top, window.innerHeight - 580));
    return ui.setQuickOpen({ x: rect.right + 8, y });
  }
  ui.setQuickOpen({ x: rect?.left ?? 80, y: (rect?.bottom ?? 40) + 6 });
}

/** Glisser-déposer : onglet ou groupe en cours de déplacement. */
type Drag = { kind: 'tab'; id: number } | { kind: 'group'; id: string } | null;

/** Propriétés posées sur un onglet ou une étiquette de groupe pour le glisser-déposer. */
type ReorderProps = Pick<
  HTMLAttributes<HTMLDivElement>,
  'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel'
> & {
  'data-reorder': string;
  'data-before': number;
  'data-next': number | 'end';
  /** Étiquette d'un groupe ouvert : sa moitié droite insère en tête du groupe. */
  'data-chip-right'?: string;
  /** Premier onglet d'un groupe ouvert : sa moitié gauche insère aussi en tête du groupe. */
  'data-chip-left'?: string;
};

/** Clé d'une position d'insertion (avant `before`, dans le groupe `chipOf` ou non). */
const dropKey = (before: number | 'end', chipOf?: string) =>
  chipOf ? `${before}:${chipOf}` : `${before}`;

/**
 * Cible sous le pointeur : insertion avant `before` (dans le groupe `chipOf` s'il est donné).
 * `vertical` : onglets sur le côté, la moitié haute d'un élément vaut sa moitié gauche.
 */
function dropTargetAt(x: number, y: number, vertical: boolean) {
  for (const el of document.elementsFromPoint(x, y)) {
    if (el.classList.contains('tab-drop-end')) return { before: 'end' as const };
    const item = el.closest<HTMLElement>('[data-reorder]');
    if (!item || item.classList.contains('dragging')) continue;
    const rect = item.getBoundingClientRect();
    const left = vertical ? y < rect.top + rect.height / 2 : x < rect.left + rect.width / 2;
    // Entre l'étiquette d'un groupe ouvert et son premier onglet : en tête du groupe.
    const chipOf = left ? item.dataset.chipLeft : item.dataset.chipRight;
    const raw = left || item.dataset.chipRight ? item.dataset.before : item.dataset.next;
    return { before: raw === 'end' ? ('end' as const) : Number(raw), chipOf };
  }
  return null;
}

/**
 * Barre d'onglets : accueil, dépôts ouverts et groupes d'onglets (à la Chromium : nom,
 * couleur, repli), réordonnables en les faisant glisser. Le glisser-déposer est fait au
 * pointeur plutôt qu'en HTML5 : Tauri intercepte ce dernier sous Windows (dépôt de
 * fichiers), et le pointeur permet de suivre l'onglet sous la souris.
 */
export function TabStrip() {
  const t = useT();
  const { tabs, groups, activeId, activate, close, move, moveGroup, toggleGroup } = useTabs();
  const [drag, setDrag] = useState<Drag>(null);
  const [dropAt, setDropAt] = useState<string | null>(null);
  const open = useUi((s) => s.open);
  const setPalette = useUi((s) => s.setPalette);
  // Onglets sur le côté (Réglages › Apparence) : panneau vertical, réductible aux initiales.
  const vertical = useSettings((s) => s.tabsPosition === 'side');
  const compact = useLayout((s) => s.tabsCompact) && vertical;
  const width = useLayout((s) => s.sizes.tabs);

  const groupOf = (id?: string) => groups.find((g) => g.id === id);
  // Onglet activé (clic, raccourci, palette…) : amené à l'écran si la barre déborde.
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      scrollRef.current
        ?.querySelector('.tab.active')
        ?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [activeId]);
  useScrollFades(scrollRef, tabs.length, !vertical);
  useWheelScroll(scrollRef, !vertical);
  // Onglets inactifs : état et fetch en arrière-plan, pour les badges.
  useTabMonitor(
    tabs.map((tab) => tab.path),
    tabs.find((tab) => tab.id === activeId)?.path ?? null,
  );

  const onDrop = (drag: Drag, beforeId: number | null, chipOf?: string) => {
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
  };

  // Glisser au pointeur. Astuce React : l'état du geste vit dans une ref (pas de rendu à
  // chaque pixel pour lui) ; seuls le décalage affiché et la cible sont des états.
  const gesture = useRef<{
    drag: NonNullable<Drag>;
    /** Position de départ sur l'axe des onglets (x en haut, y sur le côté). */
    start: number;
    moved: boolean;
    before: number | 'end' | null;
    chipOf?: string;
  } | null>(null);
  const [dx, setDx] = useState(0);
  // Un glisser se termine par un « click » sur l'onglet : il ne doit pas l'activer.
  const justDragged = useRef(false);

  const reorder = (
    drag: NonNullable<Drag>,
    before: number,
    next: number | 'end',
    chip?: { left?: string; right?: string },
  ): ReorderProps => ({
    'data-reorder': '',
    'data-before': before,
    'data-next': next,
    'data-chip-left': chip?.left,
    'data-chip-right': chip?.right,
    onPointerDown: (e) => {
      if (e.button !== 0 || (e.target as Element).closest('.tab-close, input')) return;
      gesture.current = {
        drag,
        start: vertical ? e.clientY : e.clientX,
        moved: false,
        before: null,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e) => {
      const g = gesture.current;
      if (!g) return;
      const delta = (vertical ? e.clientY : e.clientX) - g.start;
      if (!g.moved) {
        if (Math.abs(delta) < 5) return;
        g.moved = true;
        setDrag(g.drag);
        document.body.classList.add('dragging-tab');
      }
      setDx(delta);
      const target = dropTargetAt(e.clientX, e.clientY, vertical);
      g.before = target?.before ?? null;
      g.chipOf = target?.chipOf;
      setDropAt(g.before === null ? null : dropKey(g.before, g.chipOf));
    },
    onPointerUp: (e) => finish(e, true),
    onPointerCancel: (e) => finish(e, false),
  });

  const finish = (e: React.PointerEvent<HTMLDivElement>, drop: boolean) => {
    const g = gesture.current;
    gesture.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (!g?.moved) return;
    justDragged.current = true;
    setTimeout(() => (justDragged.current = false));
    document.body.classList.remove('dragging-tab');
    if (drop && g.before !== null) onDrop(g.drag, g.before === 'end' ? null : g.before, g.chipOf);
    setDrag(null);
    setDropAt(null);
    setDx(0);
  };
  const unlessDragged = (action: () => void) => () => {
    if (!justDragged.current) action();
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
  // Insertion « après » un élément : avant le suivant (onglet ou étiquette), sinon à la fin.
  // Premier onglet d'un groupe ouvert (juste après son étiquette) : identifiant du groupe.
  const firstOf = (i: number) => {
    const item = items[i];
    const prev = items[i - 1];
    return item.kind === 'tab' && prev?.kind === 'chip' ? prev.group.id : undefined;
  };
  const nextOf = (i: number): number | 'end' => {
    const next = items[i + 1];
    return !next ? 'end' : next.kind === 'tab' ? next.tab.id : next.before;
  };

  const home = (
    <button
      type="button"
      className={`tab tab-home${activeId === null ? ' active' : ''}`}
      onClick={() => activate(null)}
      title={`${t('app.tabs.home')} (${keys('H', true)})`}
    >
      <img src="/gitsune.svg" alt="" className="tab-logo" draggable={false} />
      <House size={15} className="tab-home-icon" />
      {vertical && <span className="tab-title">{t('app.tabs.home')}</span>}
    </button>
  );
  const palette = (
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
  );

  return (
    <div
      className={`tabstrip${vertical ? ' vertical' : ''}${compact ? ' compact' : ''}`}
      style={vertical && !compact ? { width } : undefined}
    >
      <GroupEditor />
      {vertical ? (
        <div className="tabstrip-head">
          {home}
          <button
            type="button"
            className="icon-btn tabs-compact"
            title={t(compact ? 'app.tabs.expandPanel' : 'app.tabs.compactPanel')}
            aria-label={t(compact ? 'app.tabs.expandPanel' : 'app.tabs.compactPanel')}
            onClick={() => useLayout.getState().toggleTabsCompact()}
          >
            {compact ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        </div>
      ) : (
        home
      )}
      {vertical && palette}

      <div
        ref={scrollRef}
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
            '-',
            {
              label: t('app.tabs.sideTabs'),
              icon: vertical ? <Check size={15} /> : undefined,
              onClick: () =>
                useSettings.getState().set({ tabsPosition: vertical ? 'top' : 'side' }),
            },
            {
              label: t('app.tabs.showBranches'),
              icon: useSettings.getState().tabBranches ? <Check size={15} /> : undefined,
              onClick: () => {
                const settings = useSettings.getState();
                settings.set({ tabBranches: !settings.tabBranches });
              },
            },
            s.tabs.length > 0 && '-',
            s.tabs.length > 0 && fetchAllItem(),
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
          {items.map((item, i) =>
            item.kind === 'chip' ? (
              <GroupChip
                key={`g-${item.group.id}`}
                group={item.group}
                dropTarget={dropAt === dropKey(item.before)}
                dragging={drag?.kind === 'group' && drag.id === item.group.id}
                dx={dx}
                vertical={vertical}
                reorder={reorder(
                  { kind: 'group', id: item.group.id },
                  item.before,
                  nextOf(i),
                  item.group.collapsed ? undefined : { right: item.group.id },
                )}
                onToggle={unlessDragged(() => toggleGroup(item.group.id))}
                onMenu={(e) => {
                  e.preventDefault();
                  openGroupEditor(item.group.id, e.currentTarget);
                }}
              />
            ) : (
              <RepoTabButton
                key={item.tab.id}
                tab={item.tab}
                group={groupOf(item.tab.groupId)}
                active={item.tab.id === activeId}
                dropTarget={dropAt === dropKey(item.tab.id, firstOf(i))}
                dragging={drag?.kind === 'tab' && drag.id === item.tab.id}
                dx={dx}
                vertical={vertical}
                reorder={reorder({ kind: 'tab', id: item.tab.id }, item.tab.id, nextOf(i), {
                  left: firstOf(i),
                })}
                onClick={unlessDragged(() => activate(item.tab.id))}
                onClose={() => close(item.tab.id)}
                onMenu={(e) => openMenu(e, tabMenu(item.tab))}
              />
            ),
          )}
        </AnimatePresence>
        <div className={`tab-drop-end${dropAt === 'end' ? ' drop' : ''}`} />
        <button
          type="button"
          className="icon-btn tab-new"
          title={`${t('app.tabs.newRepo')} (${keys('T')})`}
          onClick={(e) => toggleQuickOpen(e.currentTarget)}
        >
          <Plus size={16} />
          {vertical && <span className="tab-new-label">{t('app.tabs.newTab')}</span>}
        </button>
      </div>

      <div className="tabstrip-actions">
        {!vertical && palette}
        <UpdateBadge />
        <SourcesReviewBadge />
        <NotificationCenter />
        <button
          type="button"
          className="icon-btn"
          title={`${t('app.tabs.help')} (${shortcutText('help', t)})`}
          aria-label={t('app.tabs.help')}
          onClick={() => useHelp.getState().show()}
        >
          <CircleHelp size={16} />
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
  dragging,
  dx,
  vertical,
  reorder,
  onClick,
  onClose,
  onMenu,
}: {
  tab: RepoTab;
  group?: TabGroup;
  active: boolean;
  dropTarget: boolean;
  /** Onglet en cours de glisser : il suit le pointeur (`dx`, vers le bas sur le côté). */
  dragging: boolean;
  dx: number;
  vertical: boolean;
  reorder: ReorderProps;
  onClick: () => void;
  onClose: () => void;
  onMenu: (e: React.MouseEvent) => void;
}) {
  const t = useT();
  const info = useTabInfo(tab.path, active);
  const fetching = useTabStatus((s) => !!s.fetching[tab.path]);
  const fetchedAt = useTabStatus((s) => s.fetchedAt[tab.path]);
  const repoFetchedAt = useRepos((s) => s.repos[tab.path]?.lastFetch);
  const lastFetch = Math.max(fetchedAt ?? 0, repoFetchedAt ?? 0);
  const branch = info?.head.branch ?? (info?.head.commit ? info.head.commit.slice(0, 7) : null);
  // Branches masquées (Réglages › Apparence, ou clic droit sur la barre) : dans l'infobulle.
  const showBranch = useSettings((s) => s.tabBranches);
  const tabTitle = [
    tab.path,
    branch && !showBranch && t('app.tabs.branchTitle', { name: branch }),
    useTabs.getState().aliases[tab.path] && t('app.tabs.realName', { name: repoName(tab.path) }),
    fetching
      ? t('app.tabs.fetching')
      : lastFetch > 0 && t('app.tabs.lastFetch', { time: relativeTime(lastFetch / 1000) }),
  ]
    .filter(Boolean)
    .join('\n');
  const busy = info && info.state !== 'clean';
  const name = useTabName(tab.path);
  const renamed = name !== repoName(tab.path);
  const renaming = useTabs((s) => s.renamingId === tab.id);
  const icon = useRepoIcon(tab.path);
  // Sur le côté, l'onglet s'ouvre en hauteur ; en haut, en largeur.
  const size = vertical ? 'height' : 'width';
  // Panneau réduit aux initiales : un point signale ce qui attend (pull, push, modifications).
  const pending = !!info && info.head.ahead + info.head.behind + info.changes > 0;
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, [size]: 0 }}
      animate={{ opacity: 1, [size]: 'auto' }}
      exit={{ opacity: 0, [size]: 0 }}
      transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
      className={`tab${active ? ' active' : ''}${dropTarget ? ' drop' : ''}${group ? ' grouped' : ''}${dragging ? ' dragging' : ''}${pending ? ' pending' : ''}${info?.conflicts ? ' conflicted' : ''}`}
      style={
        {
          ...(group ? { '--group': `var(--tg-${group.color})` } : {}),
          x: dragging && !vertical ? dx : 0,
          y: dragging && vertical ? dx : 0,
        } as MotionStyle
      }
      {...reorder}
      onClick={onClick}
      onAuxClick={(e) => e.button === 1 && onClose()}
      // Double-clic : renommer. Écouté sur l'onglet, qui capture le pointeur pour le glisser.
      onDoubleClick={() => useTabs.getState().startRename(tab.id)}
      onContextMenu={onMenu}
      title={renaming ? undefined : tabTitle}
    >
      {/* Panneau des onglets réduit : l'initiale du dépôt seule (le nom en infobulle). */}
      {vertical && (
        <span className="tab-initial" aria-hidden>
          {icon ? <RepoIconGlyph icon={icon} size={16} /> : name.trim().slice(0, 1).toUpperCase()}
        </span>
      )}
      {/* Icône choisie dans les paramètres du dépôt (Apparence). */}
      {icon && <RepoIconGlyph icon={icon} size={14} className="tab-icon" />}
      {/* Nom et branche : l'un sous l'autre sur le côté (`display: contents` en haut). */}
      <span className="tab-text">
        {renaming ? (
          <TabNameInput path={tab.path} initial={name} />
        ) : (
          <span className={`tab-title${renamed ? ' renamed' : ''}`}>{name}</span>
        )}
        {/* Nom masqué : l'icône reste seulement pendant une opération (fusion, rebase…). */}
        {branch && (showBranch || busy) && (
          <span className={`tab-branch${busy ? ' busy' : ''}`}>
            <GitBranch size={11} />
            {showBranch && <span className="tab-branch-name">{branch}</span>}
          </span>
        )}
      </span>
      {fetching && (
        <RefreshCw size={11} className="tab-fetching" aria-label={t('app.tabs.fetching')} />
      )}
      {/* Branche courante supprimée sur le serveur : même marque que dans la barre latérale. */}
      {info?.head.upstreamGone && info.head.branch && (
        <GoneMark path={tab.path} branch={info.head.branch} upstream={info.head.upstream} tab />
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
 * Fondus des bords de la barre d'onglets : attributs `data-fade-left` / `data-fade-right`
 * posés selon la position de défilement. Astuce React : on écrit directement sur l'élément
 * du DOM (via la ref) plutôt que dans un état : défiler ne provoque aucun rendu.
 */
function useScrollFades(
  ref: React.RefObject<HTMLDivElement | null>,
  count: number,
  enabled: boolean,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!enabled) {
      // Onglets sur le côté : défilement vertical ordinaire, sans fondus.
      el.removeAttribute('data-fade-left');
      el.removeAttribute('data-fade-right');
      return;
    }
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      el.toggleAttribute('data-fade-left', el.scrollLeft > 1);
      el.toggleAttribute('data-fade-right', el.scrollLeft < max - 1);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    // Le conteneur et chaque onglet : un onglet qui s'ouvre s'élargit en s'animant.
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.querySelectorAll('.tab').forEach((tab) => observer.observe(tab));
    return () => {
      el.removeEventListener('scroll', update);
      observer.disconnect();
    };
  }, [ref, count, enabled]);
}

/**
 * Molette de la souris sur la barre d'onglets qui déborde : défilement horizontal (en
 * douceur, cran par cran ; un trackpad garde son glissement naturel). Écouteur natif non
 * passif : astuce React, `onWheel` est passif et ne peut pas appeler `preventDefault`.
 */
function useWheelScroll(ref: React.RefObject<HTMLDivElement | null>, enabled: boolean) {
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    // Destination des crans enchaînés : chaque cran part de la précédente, pas de la
    // position en cours d'animation (sinon des crans rapides se perdent).
    let target: number | null = null;
    let idle = 0;
    const onWheel = (e: WheelEvent) => {
      const max = el.scrollWidth - el.clientWidth;
      const delta = wheelToHorizontal(e, el.clientWidth);
      if (max <= 0 || !delta) return;
      e.preventDefault();
      if (!isWheelNotch(e)) {
        target = null;
        el.scrollLeft += delta;
        return;
      }
      target = Math.max(0, Math.min(max, (target ?? el.scrollLeft) + delta));
      el.scrollTo({ left: target, behavior: 'smooth' });
      window.clearTimeout(idle);
      idle = window.setTimeout(() => (target = null), 400);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      window.clearTimeout(idle);
    };
  }, [ref, enabled]);
}

/**
 * Édition du nom d'un onglet, à sa place. Entrée ou perte du focus : valide ; Échap :
 * annule ; vide : nom du dossier. Astuce React : `defaultValue` (champ non contrôlé) suffit
 * ici, la valeur n'est lue qu'à la validation : pas de rendu à chaque frappe.
 */
function TabNameInput({ path, initial }: { path: string; initial: string }) {
  const t = useT();
  const done = useRef(false);
  const finish = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    if (value === null) useTabs.getState().startRename(null);
    else useTabs.getState().setAlias(path, value);
  };
  return (
    <input
      className="tab-title-input"
      defaultValue={initial}
      placeholder={repoName(path)}
      aria-label={t('app.tabs.rename')}
      size={Math.max(6, initial.length)}
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      // Le glisser des onglets écoute le pointeur sur l'onglet : on l'en tient à l'écart.
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(e.currentTarget.value);
        else if (e.key === 'Escape') finish(null);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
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
          <span className="badge-num">{behind}</span>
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
          <span className="badge-num">{ahead}</span>
        </>
      ),
    },
    info.conflicts > 0 && {
      key: 'conflicts',
      className: 'tab-badge conflicts',
      title: t('app.tabs.conflicts', { count: info.conflicts }),
      content: <span className="badge-num">{info.conflicts}</span>,
    },
    info.conflicts === 0 &&
      info.changes > 0 && {
        key: 'changes',
        className: 'tab-badge',
        title: t('app.tabs.changes', { count: info.changes }),
        content: <span className="badge-num">{info.changes}</span>,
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
  dropTarget,
  dragging,
  dx,
  vertical,
  reorder,
  onToggle,
  onMenu,
}: {
  group: TabGroup;
  dropTarget: boolean;
  dragging: boolean;
  dx: number;
  vertical: boolean;
  reorder: ReorderProps;
  onToggle: () => void;
  onMenu: (e: React.MouseEvent) => void;
}) {
  const t = useT();
  const count = useTabs((s) => s.tabs.filter((t) => t.groupId === group.id).length);
  return (
    <motion.div
      layout="position"
      initial={{ opacity: 0, scale: 0.8 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.8 }}
      className={`group-chip${group.collapsed ? ' collapsed' : ''}${dropTarget ? ' drop' : ''}${dragging ? ' dragging' : ''}`}
      style={
        {
          '--group': `var(--tg-${group.color})`,
          x: dragging && !vertical ? dx : 0,
          y: dragging && vertical ? dx : 0,
        } as MotionStyle
      }
      {...reorder}
      data-group-chip={group.id}
      onClick={onToggle}
      onDoubleClick={(e) => openGroupEditor(group.id, e.currentTarget)}
      onContextMenu={onMenu}
      // Nom en tête de l'infobulle : seul moyen de le lire sur la pastille du panneau réduit.
      title={[
        group.name,
        group.collapsed ? t('app.groups.expandCount', { count }) : t('app.groups.collapseGroup'),
        t('app.groups.editHint'),
      ]
        .filter(Boolean)
        .join(' · ')}
    >
      {(group.name || group.collapsed) && <span className="group-name">{group.name || count}</span>}
      {group.collapsed && group.name && <span className="group-count">{count}</span>}
      {vertical && (
        <ChevronDown size={13} className={`group-chevron${group.collapsed ? ' rotate-up' : ''}`} />
      )}
    </motion.div>
  );
}

/** « Fetch de tous les onglets » (menus de la barre d'onglets). */
const fetchAllItem = (): MenuItem => ({
  label: t('app.tabs.fetchAll'),
  icon: <RefreshCw size={15} />,
  onClick: () => void git.fetchTabs(useTabs.getState().tabs.map((tab) => tab.path)),
});

/**
 * Menu d'un onglet, du plus propre au dépôt au plus général : actions Git (fetch, pull,
 * push), ouvrir ailleurs, l'onglet lui-même (nom, place, groupe), étiquettes, puis ce qui
 * touche plusieurs onglets et la fermeture, en bas comme dans un navigateur.
 */
function tabMenu(tab: RepoTab): MenuItem[] {
  const s = useTabs.getState();
  const path = tab.path;
  const head = openRepoInfo(path)?.head;
  return [
    `#${s.aliases[path] ?? repoName(path)}${head?.branch ? ` · ${head.branch}` : ''}`,
    ...gitMenuItems(path),
    '-',
    ...placeMenuItems(path),
    {
      label: t('identity.repoSettingsEllipsis'),
      icon: <SlidersHorizontal size={15} />,
      onClick: () => useUi.getState().open({ kind: 'repo-settings', path }),
    },
    '-',
    {
      label: t('app.tabs.rename'),
      icon: <Pencil size={15} />,
      onClick: () => {
        s.activate(tab.id);
        s.startRename(tab.id);
      },
    },
    !!s.aliases[path] && {
      label: t('app.tabs.resetName', { name: repoName(path) }),
      icon: <RotateCcw size={15} />,
      onClick: () => s.setAlias(path, null),
    },
    s.tabs.length > 1 && {
      label: t('app.tabs.move'),
      icon: <ArrowLeftRight size={15} />,
      children: [
        {
          label: t('app.tabs.moveLeft'),
          icon: <ArrowLeft size={15} />,
          shortcut: formatShortcut({ mod: true, shift: true, key: 'PageUp' }, t),
          disabled: s.tabs[0]?.id === tab.id && !tab.groupId,
          onClick: () => s.shift(tab.id, -1),
        },
        {
          label: t('app.tabs.moveRight'),
          icon: <ArrowRight size={15} />,
          shortcut: formatShortcut({ mod: true, shift: true, key: 'PageDown' }, t),
          disabled: s.tabs.at(-1)?.id === tab.id && !tab.groupId,
          onClick: () => s.shift(tab.id, 1),
        },
      ],
    },
    ...tabGroupMenuItems(tab),
    labelSubmenu(path),
    '-',
    s.tabs.length > 1 && fetchAllItem(),
    s.tabs.length > 1 && { label: t('app.tabs.closeOthers'), onClick: () => s.closeOthers(tab.id) },
    {
      label: t('app.tabs.close'),
      icon: <X size={15} />,
      shortcut: keys('W'),
      onClick: () => s.close(tab.id),
    },
  ];
}

/** Bulle d'édition d'un groupe d'onglets : nom, couleur, repli, dissociation, fermeture. */
function GroupEditor() {
  const t = useT();
  const { groupId, anchor } = useGroupEditor();
  const group = useTabs((s) => s.groups.find((g) => g.id === groupId));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!groupId) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) closeGroupEditor();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeGroupEditor();
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', closeGroupEditor);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', closeGroupEditor);
    };
  }, [groupId]);

  const s = useTabs.getState();
  // Onglets sur le côté : la bulle s'ouvre à droite de l'étiquette, sinon en dessous.
  const side = useSettings((s) => s.tabsPosition === 'side');
  const left = anchor
    ? Math.max(8, Math.min(side ? anchor.right + 8 : anchor.left, window.innerWidth - 268))
    : 0;
  const top = anchor ? (side ? anchor.top : anchor.bottom + 6) : 0;
  return (
    <AnimatePresence>
      {group && anchor && (
        <motion.div
          ref={ref}
          key={group.id}
          className="group-editor"
          style={{ left, top }}
          onKeyDown={(e) => {
            // Entrée valide, même depuis une pastille de couleur (le clic est déjà fait).
            if (e.key === 'Enter') {
              e.preventDefault();
              closeGroupEditor();
            }
          }}
          initial={{ opacity: 0, y: -6, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
          transition={{ duration: 0.14, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <input
            className="input"
            autoFocus
            value={group.name}
            placeholder={t('app.groups.namePlaceholder')}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => s.updateGroup(group.id, { name: e.target.value })}
            onBlur={(e) => s.updateGroup(group.id, { name: e.target.value.trim() })}
          />
          <div className="group-colors" role="radiogroup" aria-label={t('app.groups.color')}>
            {TAB_GROUP_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                role="radio"
                aria-checked={group.color === color}
                className={`group-color${group.color === color ? ' selected' : ''}`}
                style={{ '--swatch': `var(--tg-${color})` } as React.CSSProperties}
                title={colorName(color)}
                onClick={() => s.updateGroup(group.id, { color })}
              >
                {group.color === color && <Check size={12} strokeWidth={3} />}
              </button>
            ))}
          </div>
          <div className="group-editor-actions">
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                s.toggleGroup(group.id);
                closeGroupEditor();
              }}
            >
              <ChevronDown size={15} className={group.collapsed ? 'rotate-up' : ''} />
              {group.collapsed ? t('app.groups.expand') : t('app.groups.collapse')}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                closeGroupEditor();
                void git.fetchTabs(
                  s.tabs.filter((tab) => tab.groupId === group.id).map((tab) => tab.path),
                );
              }}
            >
              <RefreshCw size={15} />
              {t('app.groups.fetch')}
            </button>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                s.ungroup(group.id);
                closeGroupEditor();
              }}
            >
              <Ungroup size={15} />
              {t('app.groups.ungroup')}
            </button>
            <button
              type="button"
              className="menu-item danger"
              onClick={() => {
                s.closeGroup(group.id);
                closeGroupEditor();
              }}
            >
              <X size={15} />
              {t('app.groups.close')}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
