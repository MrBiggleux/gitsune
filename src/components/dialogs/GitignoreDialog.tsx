import { EyeOff } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import type { IgnoreTarget } from '../../lib/types';
import { Field, Modal, Segmented } from '../ui';
import type { DialogProps } from './Dialogs';
import { hasRules, IgnorePreviewList, useIgnorePreview } from './IgnorePreview';

/**
 * Motif personnalisé : règles .gitignore (glob, pas d'expressions régulières), fichier
 * visé, aperçu de ce qu'elles ignoreraient, et retrait éventuel des éléments déjà suivis.
 */
export function GitignoreDialog({ dialog, open, onClose }: DialogProps<'gitignore'>) {
  const t = useT();
  const [rules, setRules] = useState(dialog.initial ?? '');
  const [target, setTarget] = useState<IgnoreTarget>('gitignore');
  const [untrack, setUntrack] = useState(false);
  const preview = useIgnorePreview(dialog.path, rules);
  const tracked = preview.preview?.entries.filter((e) => e.tracked).map((e) => e.path) ?? [];
  const valid = hasRules(rules);

  const submit = async () => {
    if (!valid) return;
    onClose();
    const lines = rules.split(/\r?\n/).filter((line) => line.trim());
    await git.ignore(dialog.path, lines, target, untrack ? tracked : []);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('gitignore.dialog.title')}
      icon={<EyeOff size={18} />}
      width={640}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!valid}
            onClick={() => void submit()}
          >
            {t('gitignore.dialog.submit')}
          </button>
        </>
      }
    >
      <Field label={t('gitignore.dialog.rules')} help={t('gitignore.dialog.rulesHelp')}>
        <textarea
          autoFocus
          className="textarea mono ignore-rules"
          rows={5}
          value={rules}
          placeholder={t('gitignore.dialog.placeholder')}
          spellCheck={false}
          onChange={(e) => setRules(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void submit();
            }
          }}
        />
      </Field>
      <Field label={t('gitignore.target')} help={t(`gitignore.targetHints.${target}`)}>
        <Segmented<IgnoreTarget>
          value={target}
          onChange={setTarget}
          options={(['gitignore', 'exclude'] as const).map((value) => ({
            value,
            label: t(`gitignore.targets.${value}`),
          }))}
        />
      </Field>
      <IgnorePreviewList {...preview} />
      {tracked.length > 0 && (
        <label className="check ignore-untrack">
          <input type="checkbox" checked={untrack} onChange={(e) => setUntrack(e.target.checked)} />
          {t('gitignore.preview.untrack', { count: tracked.length })}
        </label>
      )}
    </Modal>
  );
}
