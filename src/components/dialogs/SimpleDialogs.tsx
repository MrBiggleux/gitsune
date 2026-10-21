import {
  Archive,
  CircleAlert,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitBranchPlus,
  Globe,
  PenLine,
  Tag,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { initRepo } from '../../lib/open';
import { useRepos } from '../../store/repos';
import type { Confirmation } from '../../store/ui';
import { attempt } from '../../store/toasts';
import { Field, Modal } from '../ui';
import type { DialogProps } from './Dialogs';
import { refNameError } from './refName';

/** Formulaire de dialogue : Entrée valide, bouton principal désactivé tant que `valid` est faux. */
function FormModal({
  open,
  onClose,
  title,
  icon,
  submit,
  valid,
  busy,
  danger,
  onSubmit,
  children,
  width = 440,
  focusSubmit,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon: ReactNode;
  submit: string;
  valid: boolean;
  busy?: boolean;
  danger?: boolean;
  onSubmit: () => void | Promise<void>;
  children: ReactNode;
  width?: number;
  /** Donne le focus au bouton principal (Entrée valide sans champ à remplir). */
  focusSubmit?: boolean;
}) {
  const t = useT();
  const handle = (e?: FormEvent) => {
    e?.preventDefault();
    if (valid && !busy) void onSubmit();
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      icon={icon}
      width={width}
      footer={
        <>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'danger' : 'primary'}`}
            disabled={!valid || busy}
            autoFocus={focusSubmit}
            onClick={() => handle()}
          >
            {submit}
          </button>
        </>
      }
    >
      <form onSubmit={handle} className="dialog-form">
        {children}
        {/* Bouton invisible : Entrée soumet le formulaire. */}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Champ dossier avec bouton « Parcourir ». */
export function FolderInput({
  value,
  onChange,
  title,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  title: string;
  placeholder?: string;
}) {
  const t = useT();
  return (
    <div className="input-row">
      <input
        className="input mono"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
      />
      <button
        type="button"
        className="btn"
        onClick={async () => {
          const folder = await backend.pickFolder(title);
          if (folder) onChange(folder);
        }}
      >
        <FolderOpen size={15} />
        {t('dialogs.folder.browse')}
      </button>
    </div>
  );
}

export function InitDialog({ open, onClose }: DialogProps<'init'>) {
  const t = useT();
  const [path, setPath] = useState('');
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={t('dialogs.init.title')}
      icon={<FolderPlus size={18} />}
      submit={t('dialogs.init.submit')}
      valid={!!path.trim()}
      onSubmit={async () => {
        onClose();
        await initRepo(path.trim());
      }}
    >
      <Field label={t('dialogs.init.folder')} help={t('dialogs.init.folderHelp')}>
        <FolderInput value={path} onChange={setPath} title={t('dialogs.init.pickTitle')} />
      </Field>
    </FormModal>
  );
}

export function BranchDialog({ dialog, open, onClose }: DialogProps<'branch'>) {
  const t = useT();
  const [name, setName] = useState('');
  const [checkout, setCheckout] = useState(true);
  const error = name ? refNameError(name) : null;
  const exists = useRepos((s) =>
    s.repos[dialog.path]?.refs.some((r) => r.kind === 'local' && r.shorthand === name),
  );
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={t('dialogs.branch.title')}
      icon={<GitBranchPlus size={18} />}
      submit={t(checkout ? 'dialogs.branch.createAndSwitch' : 'dialogs.branch.create')}
      valid={!!name && !error && !exists}
      onSubmit={async () => {
        onClose();
        await git.createBranch(dialog.path, name, dialog.from, checkout);
      }}
    >
      <p className="dialog-lead">
        {t('dialogs.branch.from')} <span className="ref-pill">{dialog.fromLabel}</span>
      </p>
      <Field
        label={t('dialogs.branch.name')}
        help={t(error ?? (exists ? 'dialogs.branch.exists' : 'dialogs.branch.example'))}
      >
        <input
          autoFocus
          className={`input mono${error || exists ? ' invalid' : ''}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          spellCheck={false}
          placeholder={t('dialogs.branch.placeholder')}
        />
      </Field>
      <label className="check">
        <input type="checkbox" checked={checkout} onChange={(e) => setCheckout(e.target.checked)} />
        {t('dialogs.branch.switch')}
      </label>
    </FormModal>
  );
}

export function RenameBranchDialog({ dialog, open, onClose }: DialogProps<'rename-branch'>) {
  const t = useT();
  const [name, setName] = useState(dialog.branch);
  const error = refNameError(name);
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={t('dialogs.rename.title')}
      icon={<PenLine size={18} />}
      submit={t('dialogs.rename.submit')}
      valid={!error && name !== dialog.branch}
      onSubmit={async () => {
        onClose();
        await attempt(t('dialogs.rename.failed'), () =>
          backend.renameBranch(dialog.path, dialog.branch, name),
        );
        await useRepos.getState().refresh(dialog.path);
      }}
    >
      <Field label={t('dialogs.rename.newName')} help={t(error ?? 'dialogs.rename.help')}>
        <input
          autoFocus
          className={`input mono${error ? ' invalid' : ''}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onFocus={(e) => e.target.select()}
          spellCheck={false}
        />
      </Field>
    </FormModal>
  );
}

export function TagDialog({ dialog, open, onClose }: DialogProps<'tag'>) {
  const t = useT();
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [push, setPush] = useState(false);
  const error = name ? refNameError(name) : null;
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={t('dialogs.tag.title')}
      icon={<Tag size={18} />}
      submit={t('dialogs.tag.submit')}
      valid={!!name && !error}
      onSubmit={async () => {
        onClose();
        const ok = await attempt(t('dialogs.tag.failed'), () =>
          backend.createTag(dialog.path, name, dialog.target, message.trim() || null),
        );
        await useRepos.getState().refresh(dialog.path);
        if (ok !== undefined && push) await git.pushTags(dialog.path);
      }}
    >
      <p className="dialog-lead">
        {t('dialogs.tag.onCommit')}{' '}
        <span className="ref-pill mono">{dialog.target.slice(0, 7)}</span>
      </p>
      <Field label={t('dialogs.tag.name')} help={t(error ?? 'dialogs.tag.example')}>
        <input
          autoFocus
          className={`input mono${error ? ' invalid' : ''}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          spellCheck={false}
          placeholder="v1.0.0"
        />
      </Field>
      <Field label={t('dialogs.tag.message')} help={t('dialogs.tag.messageHelp')}>
        <textarea
          className="textarea"
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </Field>
      <label className="check">
        <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} />
        {t('dialogs.tag.push')}
      </label>
    </FormModal>
  );
}

export function StashDialog({ dialog, open, onClose }: DialogProps<'stash'>) {
  const t = useT();
  const [message, setMessage] = useState('');
  const [untracked, setUntracked] = useState(true);
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={t('dialogs.stash.title')}
      icon={<Archive size={18} />}
      submit={t('dialogs.stash.submit')}
      valid
      onSubmit={async () => {
        onClose();
        await attempt(t('dialogs.stash.failed'), () =>
          backend.stashSave(dialog.path, message.trim(), untracked),
        );
        await useRepos.getState().refresh(dialog.path);
      }}
    >
      <p className="dialog-lead muted">{t('dialogs.stash.lead')}</p>
      <Field label={t('dialogs.stash.message')}>
        <input
          autoFocus
          className="input"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t('dialogs.stash.placeholder')}
        />
      </Field>
      <label className="check">
        <input
          type="checkbox"
          checked={untracked}
          onChange={(e) => setUntracked(e.target.checked)}
        />
        {t('dialogs.stash.untracked')}
      </label>
    </FormModal>
  );
}

export function RemoteDialog({ dialog, open, onClose }: DialogProps<'remote'>) {
  const t = useT();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const exists = useRepos((s) => s.repos[dialog.path]?.info?.remotes.some((r) => r.name === name));
  const error = name ? (refNameError(name) ?? (exists ? 'dialogs.remote.exists' : null)) : null;
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={t('dialogs.remote.title')}
      icon={<Globe size={18} />}
      submit={t('dialogs.remote.submit')}
      valid={!!name && !error && !!url.trim()}
      onSubmit={async () => {
        onClose();
        await attempt(t('dialogs.remote.failed'), () =>
          backend.addRemote(dialog.path, name, url.trim()),
        );
        await useRepos.getState().refresh(dialog.path);
      }}
    >
      <Field label={t('dialogs.remote.name')} help={t(error ?? 'dialogs.remote.example')}>
        <input
          autoFocus
          className={`input mono${error ? ' invalid' : ''}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          spellCheck={false}
          placeholder="upstream"
        />
      </Field>
      <Field label={t('dialogs.remote.url')} help={t('dialogs.remote.urlHelp')}>
        <input
          className="input mono"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          spellCheck={false}
          placeholder={t('dialogs.remote.urlPlaceholder')}
        />
      </Field>
    </FormModal>
  );
}

export function ConfirmDialog({
  dialog,
  open,
  onClose,
}: {
  dialog: Confirmation;
  open: boolean;
  onClose: () => void;
}) {
  const [option, setOption] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={dialog.title}
      icon={
        dialog.danger ? <CircleAlert size={18} className="danger-icon" /> : <GitBranch size={18} />
      }
      submit={dialog.confirm}
      danger={dialog.danger}
      valid
      busy={busy}
      width={460}
      focusSubmit
      onSubmit={async () => {
        setBusy(true);
        onClose();
        await dialog.onConfirm(option);
      }}
    >
      <p className="confirm-message">{dialog.message}</p>
      {dialog.option && (
        <label className="check">
          <input type="checkbox" checked={option} onChange={(e) => setOption(e.target.checked)} />
          {dialog.option}
        </label>
      )}
    </FormModal>
  );
}
