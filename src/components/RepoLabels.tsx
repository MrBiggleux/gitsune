import { AnimatePresence, motion } from 'motion/react';
import { Check, Plus, Tags, Trash2, X } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import { t, useT } from '../i18n';
import { nextLabelColor, useLabelsOf, useRepoLabels, type RepoLabel } from '../store/repoLabels';
import { TAB_GROUP_COLORS } from '../store/tabGroups';
import { confirm, useUi } from '../store/ui';
import { openMenuBelow, type MenuItem } from './Menu';

/** Couleur d'une étiquette : variable de la palette des groupes d'onglets. */
const tone = (label: Pick<RepoLabel, 'color'>) =>
  ({ '--label': `var(--tg-${label.color})` }) as CSSProperties;

/** Pastille d'une étiquette. */
export function LabelChip({
  label,
  active,
  onClick,
}: {
  label: RepoLabel;
  active?: boolean;
  onClick?: () => void;
}) {
  const className = `label-chip${active ? ' active' : ''}${onClick ? ' clickable' : ''}`;
  return onClick ? (
    <button
      type="button"
      className={className}
      style={tone(label)}
      aria-pressed={active}
      onClick={onClick}
    >
      {label.name}
    </button>
  ) : (
    <span className={className} style={tone(label)}>
      {label.name}
    </span>
  );
}

/** Étiquettes d'un dépôt (rien s'il n'en a pas). */
export function LabelChips({ path, className = '' }: { path: string; className?: string }) {
  const labels = useLabelsOf(path);
  if (!labels.length) return null;
  return (
    <span className={`label-chips ${className}`}>
      {labels.map((l) => (
        <LabelChip key={l.id} label={l} />
      ))}
    </span>
  );
}

/**
 * Sous-menu « Étiquettes » d'un dépôt (onglet, accueil) : cocher ou décocher chaque
 * étiquette, ou en créer une qui lui est aussitôt donnée.
 */
export function labelSubmenu(path: string): MenuItem {
  const { labels, assignments, toggle } = useRepoLabels.getState();
  const own = assignments[path] ?? [];
  return {
    label: t('labels.title'),
    icon: <Tags size={15} />,
    children: [
      ...labels.map((l): MenuItem => ({
        label: l.name,
        icon: own.includes(l.id) ? (
          <Check size={15} />
        ) : (
          <span className="menu-dot" style={{ background: `var(--tg-${l.color})` }} />
        ),
        onClick: () => toggle(path, l.id),
      })),
      labels.length > 0 && '-',
      {
        label: t('labels.newLabel'),
        icon: <Plus size={15} />,
        onClick: () => useUi.getState().open({ kind: 'label', assignTo: path }),
      },
    ],
  };
}

/**
 * Filtre de l'accueil par étiquettes (dépôts récents et espaces de travail) : un dépôt
 * reste visible s'il porte au moins une des étiquettes choisies.
 */
export function LabelFilterBar() {
  const t = useT();
  const labels = useRepoLabels((s) => s.labels);
  const filter = useRepoLabels((s) => s.homeFilter);
  const { toggleHomeFilter, clearHomeFilter } = useRepoLabels.getState();
  if (!labels.length) return null;
  return (
    <div className="label-filter" role="group" aria-label={t('labels.filter')}>
      <Tags size={14} className="label-filter-icon" />
      <button
        type="button"
        className={`label-chip all clickable${filter.length ? '' : ' active'}`}
        aria-pressed={!filter.length}
        onClick={clearHomeFilter}
        title={t('labels.filterHint')}
      >
        {t('labels.filterAll')}
      </button>
      {labels.map((l) => (
        <LabelChip
          key={l.id}
          label={l}
          active={filter.includes(l.id)}
          onClick={() => toggleHomeFilter(l.id)}
        />
      ))}
      <AnimatePresence>
        {filter.length > 0 && (
          <motion.button
            type="button"
            className="icon-btn small"
            title={t('labels.filterAll')}
            onClick={clearHomeFilter}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
          >
            <X size={13} />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Réglages : étiquettes modifiables sur place (nom, couleur), suppression confirmée. */
export function LabelSettings() {
  const t = useT();
  const labels = useRepoLabels((s) => s.labels);
  const assignments = useRepoLabels((s) => s.assignments);
  // Étiquette tout juste ajoutée : son champ prend le focus.
  const [fresh, setFresh] = useState<string | null>(null);
  const used = (id: string) => Object.values(assignments).filter((ids) => ids.includes(id)).length;
  const { update, create } = useRepoLabels.getState();

  const askDelete = (label: RepoLabel) => {
    const count = used(label.id);
    confirm({
      title: t('labels.deleteTitle', { name: label.name }),
      message: t('labels.deleteMessage', { count }),
      confirm: t('labels.delete'),
      danger: true,
      onConfirm: () => useRepoLabels.getState().remove(label.id),
    });
  };

  return (
    <div className="setting column">
      <div className="desc">{t('labels.settingsDesc')}</div>
      <div className="label-settings">
        {!labels.length && <div className="faint">{t('labels.none')}</div>}
        {labels.map((l) => (
          <div key={l.id} className="label-settings-row">
            <button
              type="button"
              className="label-swatch"
              style={tone(l)}
              title={t('labels.color')}
              onClick={(e) =>
                openMenuBelow(
                  e.currentTarget,
                  TAB_GROUP_COLORS.map((color) => ({
                    label: t(`app.groups.colors.${color}`),
                    icon:
                      color === l.color ? (
                        <Check size={15} />
                      ) : (
                        <span className="menu-dot" style={{ background: `var(--tg-${color})` }} />
                      ),
                    onClick: () => update(l.id, { color }),
                  })),
                )
              }
            />
            <input
              className="input label-settings-name"
              defaultValue={l.name}
              autoFocus={fresh === l.id}
              onFocus={(e) => fresh === l.id && e.currentTarget.select()}
              aria-label={t('labels.name')}
              onBlur={(e) => update(l.id, { name: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <span className="faint label-settings-used">
              {t('labels.used', { count: used(l.id) })}
            </span>
            <button
              type="button"
              className="icon-btn small"
              title={t('labels.delete')}
              onClick={() => askDelete(l)}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        className="btn small label-settings-add"
        onClick={() => setFresh(create(t('labels.newTitle'), nextLabelColor(labels)))}
      >
        <Plus size={14} /> {t('labels.add')}
      </button>
    </div>
  );
}
