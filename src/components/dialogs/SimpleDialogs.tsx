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
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { initRepo } from '../../lib/open';
import { useRepos } from '../../store/repos';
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
            Annuler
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
        Parcourir
      </button>
    </div>
  );
}

export function InitDialog({ open, onClose }: DialogProps<'init'>) {
  const [path, setPath] = useState('');
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title="Créer un dépôt"
      icon={<FolderPlus size={18} />}
      submit="Créer"
      valid={!!path.trim()}
      onSubmit={async () => {
        onClose();
        await initRepo(path.trim());
      }}
    >
      <Field
        label="Dossier"
        help="Le dossier est créé s’il n’existe pas ; un dépôt vide y est initialisé (branche main)."
      >
        <FolderInput value={path} onChange={setPath} title="Dossier du nouveau dépôt" />
      </Field>
    </FormModal>
  );
}

export function BranchDialog({ dialog, open, onClose }: DialogProps<'branch'>) {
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
      title="Nouvelle branche"
      icon={<GitBranchPlus size={18} />}
      submit={checkout ? 'Créer et basculer' : 'Créer'}
      valid={!!name && !error && !exists}
      onSubmit={async () => {
        onClose();
        await git.createBranch(dialog.path, name, dialog.from, checkout);
      }}
    >
      <p className="dialog-lead">
        À partir de <span className="ref-pill">{dialog.fromLabel}</span>
      </p>
      <Field
        label="Nom"
        help={error ?? (exists ? 'Cette branche existe déjà' : 'Ex. feature/connexion-oauth')}
      >
        <input
          autoFocus
          className={`input mono${error || exists ? ' invalid' : ''}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          spellCheck={false}
          placeholder="feature/ma-branche"
        />
      </Field>
      <label className="check">
        <input type="checkbox" checked={checkout} onChange={(e) => setCheckout(e.target.checked)} />
        Basculer sur la nouvelle branche
      </label>
    </FormModal>
  );
}

export function RenameBranchDialog({ dialog, open, onClose }: DialogProps<'rename-branch'>) {
  const [name, setName] = useState(dialog.branch);
  const error = refNameError(name);
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title="Renommer la branche"
      icon={<PenLine size={18} />}
      submit="Renommer"
      valid={!error && name !== dialog.branch}
      onSubmit={async () => {
        onClose();
        await attempt('Renommage impossible', () =>
          backend.renameBranch(dialog.path, dialog.branch, name),
        );
        await useRepos.getState().refresh(dialog.path);
      }}
    >
      <Field label="Nouveau nom" help={error ?? 'La branche suivie (upstream) est conservée.'}>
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
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [push, setPush] = useState(false);
  const error = name ? refNameError(name) : null;
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title="Nouveau tag"
      icon={<Tag size={18} />}
      submit="Créer le tag"
      valid={!!name && !error}
      onSubmit={async () => {
        onClose();
        const ok = await attempt('Création du tag impossible', () =>
          backend.createTag(dialog.path, name, dialog.target, message.trim() || null),
        );
        await useRepos.getState().refresh(dialog.path);
        if (ok !== undefined && push) await git.pushTags(dialog.path);
      }}
    >
      <p className="dialog-lead">
        Sur le commit <span className="ref-pill mono">{dialog.target.slice(0, 7)}</span>
      </p>
      <Field label="Nom" help={error ?? 'Ex. v1.2.0'}>
        <input
          autoFocus
          className={`input mono${error ? ' invalid' : ''}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          spellCheck={false}
          placeholder="v1.0.0"
        />
      </Field>
      <Field label="Message (facultatif)" help="Avec un message, le tag est annoté (auteur, date).">
        <textarea
          className="textarea"
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
      </Field>
      <label className="check">
        <input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} />
        Pousser les tags ensuite
      </label>
    </FormModal>
  );
}

export function StashDialog({ dialog, open, onClose }: DialogProps<'stash'>) {
  const [message, setMessage] = useState('');
  const [untracked, setUntracked] = useState(true);
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title="Remiser les modifications"
      icon={<Archive size={18} />}
      submit="Remiser"
      valid
      onSubmit={async () => {
        onClose();
        await attempt('Remise impossible', () =>
          backend.stashSave(dialog.path, message.trim(), untracked),
        );
        await useRepos.getState().refresh(dialog.path);
      }}
    >
      <p className="dialog-lead muted">
        Les modifications en cours sont mises de côté et la copie de travail redevient propre. Elles
        se réappliquent plus tard depuis la liste des remises.
      </p>
      <Field label="Message (facultatif)">
        <input
          autoFocus
          className="input"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="WIP : refonte du formulaire"
        />
      </Field>
      <label className="check">
        <input
          type="checkbox"
          checked={untracked}
          onChange={(e) => setUntracked(e.target.checked)}
        />
        Inclure les fichiers non suivis
      </label>
    </FormModal>
  );
}

export function RemoteDialog({ dialog, open, onClose }: DialogProps<'remote'>) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const exists = useRepos((s) => s.repos[dialog.path]?.info?.remotes.some((r) => r.name === name));
  const error = name ? (refNameError(name) ?? (exists ? 'Ce remote existe déjà' : null)) : null;
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title="Ajouter un remote"
      icon={<Globe size={18} />}
      submit="Ajouter"
      valid={!!name && !error && !!url.trim()}
      onSubmit={async () => {
        onClose();
        await attempt('Ajout du remote impossible', () =>
          backend.addRemote(dialog.path, name, url.trim()),
        );
        await useRepos.getState().refresh(dialog.path);
      }}
    >
      <Field label="Nom" help={error ?? 'Ex. origin, upstream'}>
        <input
          autoFocus
          className={`input mono${error ? ' invalid' : ''}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          spellCheck={false}
          placeholder="upstream"
        />
      </Field>
      <Field label="URL" help="HTTPS ou SSH (git@hôte:propriétaire/dépôt.git).">
        <input
          className="input mono"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          spellCheck={false}
          placeholder="https://github.com/propriétaire/dépôt.git"
        />
      </Field>
    </FormModal>
  );
}

export function ConfirmDialog({ dialog, open, onClose }: DialogProps<'confirm'>) {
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
