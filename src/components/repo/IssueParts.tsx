import { AnimatePresence, motion } from 'motion/react';
import {
  BookOpen,
  Bug,
  Check,
  CircleCheck,
  CircleDot,
  CircleSlash,
  Crown,
  Lightbulb,
  ListTodo,
  Search,
  Siren,
  Trophy,
  UserRoundPen,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '../../i18n';
import { describeError, type EngineError } from '../../i18n/errors';
import { issueStateInfo, labelColors, userName, useWorkItemLabel } from '../../lib/issues';
import { openLink } from '../../lib/openLink';
import type { HostedRepo, Issue, IssueLabel, IssueUser, ProviderKind } from '../../lib/types';
import { tokenSettingsUrl } from '../../store/accounts';
import { useUi } from '../../store/ui';
import { Avatar, Empty } from '../ui';

/**
 * Étiquette d'issue : la couleur vient de l'hébergeur (une donnée, pas une couleur du thème),
 * le texte est noir ou blanc selon ce qui se lit le mieux dessus.
 */
export function LabelChip({ label, small }: { label: IssueLabel; small?: boolean }) {
  // Astuce React : `useMemo` évite de recalculer la luminance à chaque rendu de la liste.
  // Sans couleur (tags Azure, composantes Bitbucket), la pastille prend les teintes du thème.
  const style = useMemo(() => (label.color ? labelColors(label.color) : undefined), [label.color]);
  return (
    <span
      className={`label-chip${small ? ' small' : ''}${label.color ? '' : ' neutral'}`}
      style={style}
      title={label.description ?? undefined}
    >
      {label.name}
    </span>
  );
}

/** Famille d'un type d'élément (icône et teinte du thème). */
function workItemFamily(kind: string) {
  const k = kind.toLowerCase();
  if (k === 'bug') return { tone: 'bug', Icon: Bug };
  if (k === 'task') return { tone: 'task', Icon: ListTodo };
  if (k === 'epic') return { tone: 'epic', Icon: Crown };
  if (k === 'feature') return { tone: 'feature', Icon: Trophy };
  if (k === 'incident') return { tone: 'bug', Icon: Siren };
  if (k === 'enhancement' || k === 'proposal') return { tone: 'idea', Icon: Lightbulb };
  if (k === 'issue') return { tone: 'task', Icon: CircleDot };
  // User Story, Product Backlog Item, Requirement…
  return { tone: 'story', Icon: BookOpen };
}

/** Type d'un élément de travail (Azure : Bug, User Story… ; Bitbucket : bug, task…). */
export function WorkItemType({ kind, compact }: { kind: string; compact?: boolean }) {
  const { tone, Icon } = workItemFamily(kind);
  const label = useWorkItemLabel()(kind);
  return (
    <span className={`work-item-type ${tone}${compact ? ' compact' : ''}`} title={label}>
      <Icon size={11} />
      {!compact && label}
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
    <span className="avatar-stack" title={users.map(userName).join(', ')}>
      {users.slice(0, max).map((u) => (
        <span key={u.login} className="avatar-stack-item">
          <Avatar name={userName(u)} url={u.avatarUrl} size={size} />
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
export function HostError({
  error,
  icon,
  provider,
}: {
  error: EngineError;
  icon?: ReactNode;
  provider?: ProviderKind | null;
}) {
  const t = useT();
  const accountIssue = ['missingToken', 'tokenRejected', 'forbidden', 'missingScope'].includes(
    error.code,
  );
  const text = describeError(error, t);
  return (
    <Empty icon={icon ?? <CircleDot size={40} />} title={t('issues.hostError')}>
      {/* Message de l'API parfois très long : trois lignes au plus, le reste en info-bulle. */}
      <span className="host-error-text" title={text}>
        {text}
      </span>
      {error.code === 'missingScope' && (
        <p className="issues-scope-help">
          {t(scopeHelpKey(provider), { scope: error.subject ?? 'read:project' })}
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

/** Aide pour ajouter la portée manquante, selon l'hébergeur. */
function scopeHelpKey(provider: ProviderKind | null | undefined) {
  switch (provider) {
    case 'gitlab':
      return 'issues.scopeHelpGitlab' as const;
    case 'azure':
      return 'issues.scopeHelpAzure' as const;
    case 'bitbucket':
      return 'issues.scopeHelpBitbucket' as const;
    default:
      return 'issues.scopeHelp' as const;
  }
}

/**
 * Erreur en une ligne, dans une fiche : portée manquante (avec « Comment corriger ? » qui
 * déplie l'explication et le lien vers la page des jetons), ou message tronqué à deux lignes
 * (texte complet en info-bulle). Jamais le long message brut de l'API.
 */
export function ShortError({ error, hosted }: { error: EngineError; hosted: HostedRepo | null }) {
  const t = useT();
  const [help, setHelp] = useState(false);
  if (error.code !== 'missingScope') {
    const text = describeError(error, t);
    return (
      <span className="short-error clamp" title={text}>
        {text}
      </span>
    );
  }
  const provider = hosted?.provider ?? null;
  const url = provider
    ? tokenSettingsUrl(provider, hosted?.host ?? null, provider === 'azure' ? hosted!.owner : null)
    : null;
  return (
    <span className="short-error">
      <span className="short-error-line">
        <span>{t('errors.missingScope', { subject: error.subject ?? '' })}</span>
        <button
          type="button"
          className="text-link"
          aria-expanded={help}
          onClick={() => setHelp((h) => !h)}
        >
          {t('issues.howToFix')}
        </button>
      </span>
      <AnimatePresence initial={false}>
        {help && (
          <motion.span
            className="short-error-help"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.16 }}
          >
            {t(scopeHelpKey(provider), { scope: error.subject ?? 'read:project' })}{' '}
            {url && (
              <button type="button" className="text-link" onClick={() => void openLink(url)}>
                {t('issues.openTokenSettings')}
              </button>
            )}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
