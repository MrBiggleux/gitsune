import { CircleDot, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { useIssues, useRepoIssues } from '../../store/issues';
import { SpellField } from '../SpellField';
import { Avatar, Field, Modal, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';
import { LabelChip, Picker } from '../repo/IssueParts';
import { labelItems, useHosted, userItems } from '../repo/issueTools';

/**
 * Nouvelle issue : titre, description (Markdown), étiquettes et personnes assignées. Les
 * choix proposés sont ceux du dépôt chez l'hébergeur (chargés à l'ouverture).
 */
export function NewIssueDialog({ dialog, open, onClose }: DialogProps<'new-issue'>) {
  const t = useT();
  const path = dialog.path;
  const hosted = useHosted(path);
  const meta = useRepoIssues(path).meta;
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [labels, setLabels] = useState<string[]>([]);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [picker, setPicker] = useState<{
    kind: 'labels' | 'assignees';
    anchor: HTMLElement;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void useIssues.getState().loadMeta(path);
  }, [path]);

  const valid = title.trim().length > 0 && !busy;
  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    const created = await useIssues
      .getState()
      .create(path, { title: title.trim(), body, labels, assignees });
    setBusy(false);
    if (created) onClose();
  };
  const chosenLabels = (meta?.labels ?? []).filter((l) => labels.includes(l.name));
  const people = (meta?.assignees ?? []).filter((u) => assignees.includes(u.login));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('issues.dialog.title')}
      icon={<CircleDot size={18} />}
      width={620}
      footer={
        <>
          {busy && <Spinner />}
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!valid}
            onClick={() => void submit()}
          >
            {t('issues.dialog.submit')}
          </button>
        </>
      }
    >
      <form
        className="dialog-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void submit();
          }
        }}
      >
        {hosted && (
          <p className="dialog-lead">
            {t('issues.dialog.in', { repo: `${hosted.owner}/${hosted.name}` })}
          </p>
        )}
        <Field label={t('issues.dialog.titleLabel')}>
          <SpellField
            autoFocus
            className="input"
            value={title}
            onChange={setTitle}
            placeholder={t('issues.dialog.titlePlaceholder')}
          />
        </Field>
        <Field label={t('issues.dialog.body')}>
          <SpellField
            multiline
            rows={8}
            className="input new-issue-body"
            value={body}
            onChange={setBody}
            placeholder={t('issues.dialog.bodyPlaceholder')}
          />
        </Field>
        <div className="new-issue-pickers">
          <div className="field">
            <span className="field-label">{t('issues.dialog.labels')}</span>
            <div className="new-issue-chosen">
              {chosenLabels.map((l) => (
                <button
                  key={l.name}
                  type="button"
                  className="label-remove"
                  title={t('common.remove')}
                  onClick={() => setLabels(labels.filter((x) => x !== l.name))}
                >
                  <LabelChip label={l} />
                  <X size={11} />
                </button>
              ))}
              <button
                type="button"
                className="chip-toggle"
                disabled={!meta}
                onClick={(e) => setPicker({ kind: 'labels', anchor: e.currentTarget })}
              >
                <Plus size={13} /> {t('issues.dialog.add')}
              </button>
            </div>
          </div>
          <div className="field">
            <span className="field-label">{t('issues.dialog.assignees')}</span>
            <div className="new-issue-chosen">
              {people.map((u) => (
                <button
                  key={u.login}
                  type="button"
                  className="issue-person removable"
                  title={t('common.remove')}
                  onClick={() => setAssignees(assignees.filter((x) => x !== u.login))}
                >
                  <Avatar name={u.login} url={u.avatarUrl} size={18} /> {u.login}
                  <X size={11} />
                </button>
              ))}
              <button
                type="button"
                className="chip-toggle"
                disabled={!meta}
                onClick={(e) => setPicker({ kind: 'assignees', anchor: e.currentTarget })}
              >
                <Plus size={13} /> {t('issues.dialog.add')}
              </button>
            </div>
          </div>
        </div>
        <button type="submit" hidden />
      </form>
      <Picker
        anchor={picker?.anchor ?? null}
        items={
          picker?.kind === 'labels'
            ? labelItems(meta?.labels ?? [])
            : userItems(meta?.assignees ?? [])
        }
        selected={picker?.kind === 'labels' ? labels : assignees}
        onChange={picker?.kind === 'labels' ? setLabels : setAssignees}
        onClose={() => setPicker(null)}
      />
    </Modal>
  );
}
