import { AnimatePresence, motion } from 'motion/react';
import { Check, CircleCheck, CircleDot, CircleSlash, Search, UserRoundPen } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { describeError, type EngineError } from '../../i18n/errors';
import { issueStateInfo, labelColors } from '../../lib/issues';
import type { Issue, IssueLabel, IssueUser } from '../../lib/types';
import { useUi } from '../../store/ui';
import { Avatar, Empty } from '../ui';

/**
 * Étiquette d'issue : la couleur vient de l'hébergeur (une donnée, pas une couleur du thème),
 * le texte est noir ou blanc selon ce qui se lit le mieux dessus.
 */
export function LabelChip({ label, small }: { label: IssueLabel; small?: boolean }) {
  // Astuce React : `useMemo` évite de recalculer la luminance à chaque rendu de la liste.
  const style = useMemo(() => labelColors(label.color), [label.color]);
  return (
    <span
      className={`label-chip${small ? ' small' : ''}`}
      style={style}
      title={label.description ?? undefined}
    >
      {label.name}
    </span>
  );
}

export function IssueStateIcon({
  issue,
  size = 16,
}: {
  issue: Pick<Issue, 'state' | 'stateReason'>;
  size?: number;
}) {
  const t = useT();
  const { key, tone } = issueStateInfo(issue);
  const Icon = tone === 'open' ? CircleDot : tone === 'completed' ? CircleCheck : CircleSlash;
  return (
    <span className={`issue-state ${tone}`} title={t(key)}>
      <Icon size={size} />
    </span>
  );
}

/** Avatars qui se chevauchent (personnes assignées). */
export function AvatarStack({
  users,
  max = 3,
  size = 20,
}: {
  users: IssueUser[];
  max?: number;
  size?: number;
}) {
  if (!users.length) return null;
  const extra = users.length - max;
  return (
    <span className="avatar-stack" title={users.map((u) => u.login).join(', ')}>
      {users.slice(0, max).map((u) => (
        <span key={u.login} className="avatar-stack-item">
          <Avatar name={u.login} url={u.avatarUrl} size={size} />
        </span>
      ))}
      {extra > 0 && <span className="avatar-stack-more">+{extra}</span>}
    </span>
  );
}

export interface PickerItem {
  id: string;
  label: ReactNode;
  /** Texte cherché par le filtre. */
  keywords: string;
}

/**
 * Liste à cocher dans une bulle, sous un bouton (étiquettes, personnes). Elle reste ouverte
 * pendant les choix ; clic à l'extérieur ou Échap pour la fermer. Rendue dans un portail pour
 * ne pas être coupée par les zones qui défilent.
 */
export function Picker({
  anchor,
  items,
  selected,
  onChange,
  onClose,
  multiple = true,
}: {
  anchor: HTMLElement | null;
  items: PickerItem[];
  selected: string[];
  onChange: (selected: string[]) => void;
  onClose: () => void;
  multiple?: boolean;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState('');
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [active, setActive] = useState(0);

  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const rect = anchor.getBoundingClientRect();
    const { width, height } = ref.current.getBoundingClientRect();
    const below = rect.bottom + 6;
    setPosition({
      x: Math.max(6, Math.min(rect.left, window.innerWidth - width - 8)),
      y: below + height > window.innerHeight - 8 ? Math.max(6, rect.top - height - 6) : below,
    });
  }, [anchor, items.length]);

  useEffect(() => {
    if (!anchor) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!ref.current?.contains(target) && !anchor.contains(target)) onClose();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [anchor, onClose]);

  const query = filter.trim().toLowerCase();
  const visible = items.filter((i) => !query || i.keywords.toLowerCase().includes(query));
  const toggle = (id: string) => {
    if (!multiple) {
      onChange(selected.includes(id) ? [] : [id]);
      onClose();
      return;
    }
    onChange(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id]);
  };

  return createPortal(
    <AnimatePresence>
      {anchor && (
        <motion.div
          ref={ref}
          className="picker"
          data-own-escape
          style={{ left: position.x, top: position.y }}
          initial={{ opacity: 0, y: -4, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, scale: 0.98 }}
          transition={{ duration: 0.12 }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              onClose();
            } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setActive((a) => (a + step + visible.length) % Math.max(1, visible.length));
            } else if (e.key === 'Enter' && visible[active]) {
              e.preventDefault();
              toggle(visible[active].id);
            }
          }}
        >
          <div className="picker-search">
            <Search size={13} />
            <input
              autoFocus
              value={filter}
              placeholder={t('issues.picker.filter')}
              onChange={(e) => {
                setFilter(e.target.value);
                setActive(0);
              }}
              spellCheck={false}
            />
          </div>
          <div className="picker-list" role="listbox" aria-multiselectable={multiple}>
            {visible.map((item, i) => {
              const on = selected.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={on}
                  className={`picker-item${i === active ? ' active' : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => toggle(item.id)}
                >
                  <span className={`picker-check${on ? ' on' : ''}`}>
                    {on && <Check size={12} strokeWidth={3} />}
                  </span>
                  {item.label}
                </button>
              );
            })}
            {!visible.length && <div className="picker-empty">{t('issues.picker.empty')}</div>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/**
 * Erreur de l'hébergeur, avec la marche à suivre : jeton absent ou refusé (fenêtre des
 * comptes), portée manquante (laquelle ajouter).
 */
export function HostError({ error, icon }: { error: EngineError; icon?: ReactNode }) {
  const t = useT();
  const accountIssue = ['missingToken', 'tokenRejected', 'forbidden', 'missingScope'].includes(
    error.code,
  );
  return (
    <Empty icon={icon ?? <CircleDot size={40} />} title={t('issues.hostError')}>
      {describeError(error, t)}
      {error.code === 'missingScope' && (
        <p className="issues-scope-help">
          {t('issues.scopeHelp', { scope: error.subject ?? 'read:project' })}
        </p>
      )}
      {accountIssue && (
        <div className="row-gap">
          <button
            type="button"
            className="btn"
            onClick={() => useUi.getState().open({ kind: 'accounts' })}
          >
            <UserRoundPen size={15} /> {t('issues.manageAccounts')}
          </button>
        </div>
      )}
    </Empty>
  );
}
