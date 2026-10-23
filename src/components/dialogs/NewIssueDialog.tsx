import { CircleDot, Plus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { useIssues, useRepoIssues } from '../../store/issues';
import { SpellField } from '../SpellField';
import { Avatar, Field, Modal, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';
import { userName } from '../../lib/issues';
import { LabelChip, Picker, WorkItemType } from '../repo/IssueParts';
import { labelItems, useHosted, userItems } from '../repo/issueTools';

/** Type proposé d'office : « Issue » (Azure, processus Basic), sinon un type courant. */
const PREFERRED_KINDS = ['issue', 'bug', 'user story', 'product backlog item', 'requirement'];
function defaultKind(kinds: string[]): string | null {
  for (const preferred of PREFERRED_KINDS) {
    const found = kinds.find((k) => k.toLowerCase() === preferred);
    if (found) return found;
  }
  return kinds[0] ?? null;
}

/**
 * Nouvelle issue : titre, description (Markdown), étiquettes et personnes assignées, et le
 * type d'élément chez Azure Boards et Bitbucket. Les choix proposés sont ceux du dépôt chez
 * l'hébergeur (chargés à l'ouverture).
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
  // Astuce React : `null` = « pas encore choisi » ; le type par défaut se calcule au rendu
  // (une fois les types chargés) plutôt que d'être recopié dans l'état par un effet.
  const [chosenKind, setChosenKind] = useState<string | null>(null);
  const kinds = meta?.workItemTypes ?? [];
  const kind = chosenKind ?? defaultKind(kinds);
  const singleAssignee = !!meta?.singleAssignee;
  // Bitbucket : une seule composante (présentée comme étiquette) par issue.
  const singleLabel = hosted?.provider === 'bitbucket';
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
    const created = await useIssues.getState().create(path, {
      title: title.trim(),
      body,
      labels,
      assignees,
      workItemType: kinds.length ? kind : null,
    });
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
        {kinds.length > 0 && (
          <div className="field">
            <span className="field-label">{t('issues.dialog.kind')}</span>
            <div className="new-issue-kinds" role="radiogroup" aria-label={t('issues.dialog.kind')}>
              {kinds.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={k === kind}
                  className={`new-issue-kind${k === kind ? ' on' : ''}`}
                  onClick={() => setChosenKind(k)}
                >
                  <WorkItemType kind={k} />
                </button>
              ))}
            </div>
          </div>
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
                  <Avatar name={userName(u)} url={u.avatarUrl} size={18} /> {userName(u)}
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
        multiple={picker?.kind === 'labels' ? !singleLabel : !singleAssignee}
      />
    </Modal>
  );
}
