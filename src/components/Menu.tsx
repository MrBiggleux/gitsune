import { ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';

export interface MenuEntry {
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  /** Facultatif pour une entrée qui ouvre un sous-menu (`children`). */
  onClick?: () => void;
  /** Sous-menu : ouvert au survol, au clic ou avec → ; refermé avec ←. */
  children?: MenuItem[];
}

/** `'-'` : séparateur ; une chaîne commençant par `#` : titre de section. */
export type MenuItem = MenuEntry | '-' | `#${string}` | false | null | undefined | '';

type Shown = Exclude<MenuItem, false | null | undefined | ''>;
const shown = (items: MenuItem[]) => items.filter(Boolean) as Shown[];

interface MenuState {
  menu: { x: number; y: number; items: MenuItem[] } | null;
  show: (x: number, y: number, items: MenuItem[]) => void;
  hide: () => void;
}

const useMenu = create<MenuState>()((set) => ({
  menu: null,
  show: (x, y, items) => set({ menu: { x, y, items } }),
  hide: () => set({ menu: null }),
}));

/** Ouvre un menu contextuel à la position de l'évènement (clic droit). */
export function openMenu(
  event: { clientX: number; clientY: number; preventDefault: () => void },
  items: MenuItem[],
) {
  event.preventDefault();
  useMenu.getState().show(event.clientX, event.clientY, items);
}

/** Ouvre un menu sous un bouton. */
export function openMenuBelow(element: HTMLElement, items: MenuItem[]) {
  const rect = element.getBoundingClientRect();
  useMenu.getState().show(rect.left, rect.bottom + 4, items);
}

/** Entrées activables d'un panneau (sans celles de ses sous-menus). */
const entriesOf = (panel: Element | null) =>
  panel ? [...panel.querySelectorAll<HTMLButtonElement>(':scope > .menu-item:not(:disabled)')] : [];

/** Menu contextuel unique de l'application (placé une fois dans App). */
export function ContextMenu() {
  const { menu, hide } = useMenu();
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  // Garde le menu dans la fenêtre.
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const { width, height } = ref.current.getBoundingClientRect();
    setPosition({
      x: Math.max(4, Math.min(menu.x, window.innerWidth - width - 6)),
      y: Math.max(4, Math.min(menu.y, window.innerHeight - height - 6)),
    });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        // Flèches sans entrée active : on entre dans le menu par le clavier.
        if (
          (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
          !ref.current?.contains(document.activeElement)
        ) {
          const entries = entriesOf(ref.current?.firstElementChild ?? null);
          (e.key === 'ArrowDown' ? entries[0] : entries.at(-1))?.focus();
          e.preventDefault();
          return;
        }
        if (e.key !== 'Escape') return;
      }
      // Les sous-menus sont dans le panneau principal : un clic dedans ne ferme rien.
      if (e.type === 'mousedown' && ref.current?.contains(e.target as Node)) return;
      hide();
    };
    window.addEventListener('mousedown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('mousedown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [menu, hide]);

  return (
    <AnimatePresence>
      {menu && (
        <motion.div
          ref={ref}
          className="menu"
          role="menu"
          style={{ left: position.x, top: position.y }}
          initial={{ opacity: 0, scale: 0.96, y: -4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.08 } }}
          transition={{ duration: 0.12, ease: [0.2, 0.8, 0.2, 1] }}
          onContextMenu={(e) => e.preventDefault()}
        >
          <MenuEntries items={shown(menu.items)} hide={hide} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Entrées d'un panneau (menu principal ou sous-menu) et, s'il y en a un d'ouvert, son
 * sous-menu. Astuce React : le composant s'appelle lui-même pour les sous-menus (rendu
 * récursif), chaque niveau gardant son propre état « quel sous-menu est ouvert ».
 */
function MenuEntries({
  items,
  hide,
  onBack,
}: {
  items: Shown[];
  hide: () => void;
  /** Sous-menu : ← le referme et rend le focus à l'entrée parente. */
  onBack?: () => void;
}) {
  // Sous-menu ouvert : index de l'entrée, son bouton (repère de placement) et s'il a été
  // ouvert au clavier (le focus va alors à sa première entrée).
  const [open, setOpen] = useState<{
    index: number;
    anchor: HTMLButtonElement;
    byKey: boolean;
  } | null>(null);

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const panel = e.currentTarget;
    // Les touches d'un sous-menu ouvert sont traitées par lui (il est plus bas dans l'arbre).
    if (!(e.target instanceof HTMLElement) || e.target.parentElement !== panel) return;
    const entries = entriesOf(panel);
    const current = entries.indexOf(e.target as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const step = e.key === 'ArrowDown' ? 1 : -1;
      entries[(current + step + entries.length) % entries.length]?.focus();
    } else if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
      const button = e.target as HTMLButtonElement;
      const index = Number(button.dataset.index);
      const item = items[index];
      if (typeof item !== 'object' || !item.children) return;
      setOpen({ index, anchor: button, byKey: true });
    } else if (e.key === 'ArrowLeft' && onBack) {
      onBack();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div className="menu-entries" onKeyDown={onKeyDown}>
      {items.map((item, i) => {
        if (item === '-') return <div key={i} className="menu-sep" />;
        if (typeof item === 'string') {
          return (
            <div key={i} className="menu-title">
              {item.slice(1)}
            </div>
          );
        }
        const sub = !!item.children;
        const isOpen = open?.index === i;
        return (
          <button
            key={i}
            data-index={i}
            type="button"
            role="menuitem"
            aria-haspopup={sub || undefined}
            aria-expanded={sub ? isOpen : undefined}
            className={`menu-item${item.danger ? ' danger' : ''}${isOpen ? ' open' : ''}`}
            disabled={item.disabled}
            onMouseEnter={(e) => {
              // Le survol déplace aussi le focus : le clavier reprend là où est la souris.
              e.currentTarget.focus({ preventScroll: true });
              setOpen(sub ? { index: i, anchor: e.currentTarget, byKey: false } : null);
            }}
            onClick={(e) => {
              if (sub) return setOpen({ index: i, anchor: e.currentTarget, byKey: false });
              hide();
              item.onClick?.();
            }}
          >
            <span className="menu-icon">{item.icon}</span>
            <span className="menu-label" title={item.label}>
              {item.label}
            </span>
            {item.shortcut && <span className="menu-shortcut">{item.shortcut}</span>}
            {sub && <ChevronRight size={14} className="menu-sub-arrow" />}
          </button>
        );
      })}
      <AnimatePresence>
        {open && typeof items[open.index] === 'object' && (
          <SubMenu
            key={open.index}
            anchor={open.anchor}
            items={shown((items[open.index] as MenuEntry).children ?? [])}
            focusFirst={open.byKey}
            hide={hide}
            onBack={() => {
              setOpen(null);
              open.anchor.focus();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Sous-menu, placé à droite de son entrée (à gauche s'il n'y a pas la place) et gardé
 * dans la fenêtre. Il est dans le panneau parent (positionné en absolu par rapport à lui),
 * si bien qu'un clic dedans compte comme un clic dans le menu.
 */
function SubMenu({
  anchor,
  items,
  focusFirst,
  hide,
  onBack,
}: {
  anchor: HTMLButtonElement;
  items: Shown[];
  focusFirst: boolean;
  hide: () => void;
  onBack: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; flip: boolean } | null>(
    null,
  );

  useLayoutEffect(() => {
    const panel = ref.current;
    const parent = panel?.offsetParent as HTMLElement | null;
    if (!panel || !parent) return;
    const item = anchor.getBoundingClientRect();
    const box = parent.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = panel;
    const flip = item.right + width + 6 > window.innerWidth;
    const x = flip ? item.left - width - 2 : item.right + 2;
    const y = Math.max(4, Math.min(item.top - 6, window.innerHeight - height - 6));
    setPosition({
      left: x - box.left - parent.clientLeft,
      top: y - box.top - parent.clientTop,
      flip,
    });
  }, [anchor, items]);

  useEffect(() => {
    if (focusFirst && position) entriesOf(ref.current?.firstElementChild ?? null)[0]?.focus();
  }, [focusFirst, position]);

  return (
    <motion.div
      ref={ref}
      className="menu submenu"
      role="menu"
      style={{
        left: position?.left ?? 0,
        top: position?.top ?? 0,
        visibility: position ? 'visible' : 'hidden',
        transformOrigin: position?.flip ? 'top right' : 'top left',
      }}
      initial={{ opacity: 0, x: -4 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.06 } }}
      transition={{ duration: 0.12, ease: [0.2, 0.8, 0.2, 1] }}
    >
      <MenuEntries items={items} hide={hide} onBack={onBack} />
    </motion.div>
  );
}
