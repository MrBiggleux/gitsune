import { Check, Tag } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useT } from '../../i18n';
import { nextLabelColor, useRepoLabels } from '../../store/repoLabels';
import { TAB_GROUP_COLORS, type TabGroupColor } from '../../store/tabGroups';
import { LabelChip } from '../RepoLabels';
import { Field, Modal } from '../ui';
import type { DialogProps } from './Dialogs';

/** Création (et ajout au dépôt `assignTo`) ou modification d'une étiquette de dépôt. */
export function LabelDialog({ dialog, open, onClose }: DialogProps<'label'>) {
  const t = useT();
  const labels = useRepoLabels((s) => s.labels);
  const existing = labels.find((l) => l.id === dialog.id);
  const [name, setName] = useState(existing?.name ?? '');
  const [color, setColor] = useState<TabGroupColor>(existing?.color ?? nextLabelColor(labels));
  const taken = labels.some(
    (l) => l.id !== existing?.id && l.name.toLowerCase() === name.trim().toLowerCase(),
  );
  const valid = !!name.trim() && !taken;

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid) return;
    const store = useRepoLabels.getState();
    if (existing) store.update(existing.id, { name, color });
    else store.create(name, color, dialog.assignTo);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t(existing ? 'labels.editTitle' : 'labels.newTitle')}
      icon={<Tag size={18} />}
      width={420}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn primary" disabled={!valid} onClick={() => submit()}>
            {t(existing ? 'labels.save' : 'labels.create')}
          </button>
        </>
      }
    >
      <form onSubmit={submit}>
        <Field label={t('labels.name')} help={taken ? t('labels.exists') : undefined}>
          <input
            autoFocus
            className={`input${taken ? ' invalid' : ''}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('labels.namePlaceholder')}
          />
        </Field>
        <Field label={t('labels.color')}>
          <div className="label-colors" role="radiogroup">
            {TAB_GROUP_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={c === color}
                className={`label-swatch large${c === color ? ' selected' : ''}`}
                style={{ '--label': `var(--tg-${c})` } as React.CSSProperties}
                title={t(`app.groups.colors.${c}`)}
                onClick={() => setColor(c)}
              >
                {c === color && <Check size={13} />}
              </button>
            ))}
          </div>
        </Field>
        <div className="label-preview">
          <LabelChip label={{ id: '', name: name.trim() || t('labels.newTitle'), color }} />
        </div>
      </form>
    </Modal>
  );
}
