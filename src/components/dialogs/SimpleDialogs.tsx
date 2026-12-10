import {
  Archive,
  ArrowRight,
  Check,
  CircleAlert,
  CircleCheck,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GitBranch,
  GitBranchPlus,
  GitMerge,
  Globe,
  Loader2,
  PenLine,
  PlugZap,
  Plus,
  Tag,
  TriangleAlert,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useT } from '../../i18n';
import { git } from '../../lib/actions';
import { backend } from '../../lib/backend';
import { initRepo } from '../../lib/open';
import { useRepos } from '../../store/repos';
import { accountsForHost, remoteTarget, useAccounts } from '../../store/accounts';
import { AccountPicker, useChosenAccount } from './AccountPicker';
import { useUi, type Confirmation } from '../../store/ui';
import { attempt, errorText, notify } from '../../store/toasts';
import { Field, Modal, Segmented } from '../ui';
import type { DialogProps } from './Dialogs';
import type { RemoteCheck, RemoteRepo } from '../../lib/types';
import { preferredProtocol, suggestRemoteName, type RemoteProtocol } from '../../lib/remotePick';
import { RepoAccountBar, RepoBrowser, useAccountRepos, type RepoPick } from './RepoBrowser';
import { refNameError } from './refName';
import { setPrimaryRemote } from '../../lib/primaryRemote';
import { flowKindOf, isTaggedKind } from '../../lib/flow';
import { useWorktrees } from '../../store/worktrees';
import { Combobox } from '../Select';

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
  className,
  hint,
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
  className?: string;
  /** Texte discret à gauche des boutons (l'URL choisie, par exemple). */
  hint?: string;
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
      className={className}
      footer={
        <>
          {hint !== undefined && (
            <span className="footer-hint mono ellipsis" title={hint}>
              {hint}
            </span>
          )}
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
  const [name, setName] = useState(dialog.name ?? '');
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

/** Nom de dossier tiré d'une branche (`feature/palette` → `feature-palette`). */
const folderOf = (branch: string) =>
  branch
    .replace(/^[^/]+\/(?=.)/, (prefix) => (/^(origin|upstream)\//.test(prefix) ? '' : prefix))
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'worktree';

/**
 * Nouveau worktree : branche existante (locale, ou distante : une branche locale qui la suit
 * est créée) ou nouvelle branche depuis un point de départ, dans un dossier proposé à côté
 * du dépôt (`<dépôt>.worktrees/<branche>`), ouvert ensuite dans un onglet.
 */
export function WorktreeDialog({ dialog, open, onClose }: DialogProps<'worktree'>) {
  const t = useT();
  const refs = useRepos((s) => s.repos[dialog.path]?.refs);
  const head = useRepos((s) => s.repos[dialog.path]?.info?.head.branch ?? null);
  const taken = useWorktrees((s) => s.lists[dialog.path]);
  const [mode, setMode] = useState<'existing' | 'new'>(dialog.branch ? 'existing' : 'new');
  const [branch, setBranch] = useState(dialog.branch ?? '');
  const [name, setName] = useState('');
  const [base, setBase] = useState(head ?? 'HEAD');
  const [folder, setFolder] = useState<string | null>(null);
  const [openTab, setOpenTab] = useState(true);

  const { locals, remotes } = useMemo(() => {
    const busy = new Set((taken ?? []).map((w) => w.branch).filter(Boolean));
    const local = (refs ?? []).filter((r) => r.kind === 'local').map((r) => r.shorthand);
    const remote = (refs ?? [])
      .filter((r) => r.kind === 'remote' && !r.shorthand.endsWith('/HEAD'))
      .map((r) => r.shorthand);
    return { locals: local.filter((b) => !busy.has(b)), remotes: remote, all: local };
  }, [refs, taken]);

  // Branche distante choisie : une branche locale du même nom la suivra (sauf si elle existe).
  const isRemote = mode === 'existing' && remotes.includes(branch) && !locals.includes(branch);
  const localName =
    mode === 'new' ? name.trim() : isRemote ? branch.split('/').slice(1).join('/') : branch;
  const localExists = (refs ?? []).some((r) => r.kind === 'local' && r.shorthand === localName);
  const nameError = mode === 'new' && name ? refNameError(name) : null;
  const sep = dialog.path.includes('\\') && !dialog.path.includes('/') ? '\\' : '/';
  const parent = dialog.path.replace(/[\\/]+$/, '');
  const suggested = `${parent}.worktrees${sep}${folderOf(localName || 'worktree')}`;
  const target = folder ?? suggested;
  const busyBranch = mode === 'existing' && !isRemote && !locals.includes(branch);
  const valid =
    !!localName &&
    !!target.trim() &&
    !nameError &&
    (mode === 'new' ? !localExists && !!base.trim() : !busyBranch && !(isRemote && localExists));

  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={t('worktrees.dialog.title')}
      icon={<FolderTree size={18} />}
      submit={t('worktrees.dialog.create')}
      valid={valid}
      width={520}
      onSubmit={async () => {
        onClose();
        await git.addWorktree(
          dialog.path,
          {
            path: target.trim(),
            branch: localName,
            base: mode === 'new' ? base.trim() : isRemote ? branch : null,
          },
          openTab,
        );
      }}
    >
      <p className="dialog-lead">{t('worktrees.dialog.lead')}</p>
      <Segmented<'existing' | 'new'>
        value={mode}
        onChange={setMode}
        options={[
          { value: 'existing', label: t('worktrees.dialog.existing') },
          { value: 'new', label: t('worktrees.dialog.new') },
        ]}
      />
      {mode === 'existing' ? (
        <Field
          label={t('worktrees.dialog.branch')}
          help={
            busyBranch && branch
              ? t('worktrees.dialog.busy')
              : isRemote
                ? t(localExists ? 'worktrees.dialog.localExists' : 'worktrees.dialog.tracking', {
                    name: localName,
                  })
                : t('worktrees.dialog.branchHelp')
          }
        >
          <Combobox
            autoFocus
            className={`input mono${busyBranch && branch ? ' invalid' : ''}`}
            value={branch}
            onChange={setBranch}
            suggestions={[...locals, ...remotes]}
            spellCheck={false}
          />
        </Field>
      ) : (
        <>
          <Field
            label={t('worktrees.dialog.name')}
            help={t(
              nameError ?? (localExists ? 'dialogs.branch.exists' : 'dialogs.branch.example'),
            )}
          >
            <input
              autoFocus
              className={`input mono${nameError || localExists ? ' invalid' : ''}`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              spellCheck={false}
              placeholder={t('dialogs.branch.placeholder')}
            />
          </Field>
          <Field label={t('worktrees.dialog.base')} help={t('worktrees.dialog.baseHelp')}>
            <Combobox
              className="input mono"
              value={base}
              onChange={setBase}
              suggestions={['HEAD', ...locals.concat(remotes)]}
              spellCheck={false}
            />
          </Field>
        </>
      )}
      <Field label={t('worktrees.dialog.folder')} help={t('worktrees.dialog.folderHelp')}>
        <FolderInput value={target} onChange={setFolder} title={t('worktrees.dialog.pickFolder')} />
      </Field>
      <label className="check">
        <input type="checkbox" checked={openTab} onChange={(e) => setOpenTab(e.target.checked)} />
        {t('worktrees.dialog.openTab')}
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
          backend
            .createTag(dialog.path, name, dialog.target, message.trim() || null)
            .then(() => true),
        );
        await useRepos.getState().refresh(dialog.path);
        if (ok && push) await git.pushTags(dialog.path);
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
  // Fichiers non suivis : leur nombre, et les dossiers pris d'un bloc (`.angular/`, `dist/`
  // non ignorés…), à hacher puis effacer un à un : un stash de plusieurs dizaines de
  // secondes sur un gros dossier. Astuce React : sélecteur étroit, puis `useMemo`.
  const unstaged = useRepos((s) => s.repos[dialog.path]?.status?.unstaged);
  const staged = useRepos((s) => s.repos[dialog.path]?.status?.staged);
  const { untrackedFiles, untrackedDirs, tracked } = useMemo(() => {
    const untrackedList = (unstaged ?? []).filter((f) => f.status === 'untracked');
    return {
      untrackedFiles: untrackedList.length,
      untrackedDirs: untrackedList.filter((f) => f.directory).map((f) => f.path),
      tracked: (unstaged?.length ?? 0) - untrackedList.length + (staged?.length ?? 0),
    };
  }, [unstaged, staged]);
  // Décochée par défaut, comme `git stash` ; cochée seulement s'il n'y a rien d'autre.
  const [untracked, setUntracked] = useState(() => tracked === 0 && untrackedFiles > 0);
  // Décochée à chaque ouverture : la copie de travail redevient propre, comme `git stash`.
  const [keep, setKeep] = useState(false);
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
        // Notification pendant l'opération, résultat, rechargement : `actions.ts`.
        await git.stashSave(dialog.path, message.trim(), untracked, keep);
      }}
    >
      <p className="dialog-lead muted">
        {t(keep ? 'dialogs.stash.leadKeep' : 'dialogs.stash.lead')}
      </p>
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
          disabled={untrackedFiles === 0}
          onChange={(e) => setUntracked(e.target.checked)}
        />
        {untrackedFiles > 0
          ? t('dialogs.stash.untrackedCount', { count: untrackedFiles })
          : t('dialogs.stash.untracked')}
      </label>
      {untracked && untrackedDirs.length > 0 && (
        <p className="dialog-warning">
          {t('dialogs.stash.untrackedDirs', {
            dirs: untrackedDirs.slice(0, 3).join(', ') + (untrackedDirs.length > 3 ? '…' : ''),
          })}
        </p>
      )}
      <label className="check">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
        {t('dialogs.stash.keep')}
      </label>
    </FormModal>
  );
}

/** Vérification de l'accès à un remote, pour l'URL et le compte de `key`. */
type RemoteCheckState =
  | { key: string; status: 'checking' }
  | { key: string; status: 'ok'; result: RemoteCheck }
  | { key: string; status: 'error'; message: string };

/** Ajout d'un remote : choix dans les dépôts des comptes (comme le clone) ou URL saisie. */
type RemoteSource = 'repos' | 'url';

/**
 * Ajout ou modification d'un remote : nom, URL (fetch et push) et compte utilisé. À l'ajout,
 * le dépôt peut se choisir dans la liste de ceux des comptes, sans aller chercher son URL
 * chez l'hébergeur ; le nouveau remote est ensuite récupéré (fetch).
 */
export function RemoteDialog({ dialog, open, onClose }: DialogProps<'remote'>) {
  const t = useT();
  const editing = !!dialog.name;
  const remotes = useRepos((s) => s.repos[dialog.path]?.info?.remotes);
  const existing = editing ? remotes?.find((r) => r.name === dialog.name) : null;
  // Astuce React : `null` = nom pas encore saisi ; on affiche alors le nom proposé d'après
  // le dépôt choisi, calculé à chaque rendu plutôt que recopié dans l'état par un effet.
  const [typedName, setTypedName] = useState<string | null>(dialog.name ?? null);
  const [url, setUrl] = useState(existing?.url ?? '');
  const [splitPush, setSplitPush] = useState(!!existing?.pushUrl);
  const [pushUrl, setPushUrl] = useState(existing?.pushUrl ?? '');

  // Ajout : en faire le remote principal (proposé seulement s'il y en a déjà un autre).
  const [makePrimary, setMakePrimary] = useState(false);
  const [source, setSource] = useState<RemoteSource>('repos');
  const browser = useAccountRepos(!editing && source === 'repos');
  // Sans compte, seule la saisie de l'URL reste possible.
  const fromRepos = !editing && source === 'repos' && !(browser.loaded && !browser.accounts.length);
  const [selected, setSelected] = useState<RemoteRepo | null>(null);
  // Protocole des remotes existants (un dépôt cloné en SSH reçoit un remote SSH).
  const [protocol, setProtocol] = useState<RemoteProtocol>(() =>
    preferredProtocol((remotes ?? []).map((r) => r.url)),
  );
  const urlOf = (repo: RemoteRepo) =>
    protocol === 'ssh' && repo.sshUrl ? repo.sshUrl : repo.httpsUrl;
  const finalUrl = fromRepos ? (selected ? urlOf(selected) : '') : url.trim();

  const taken = (remotes ?? []).map((r) => r.name).filter((n) => n !== dialog.name);
  const nameFor = (repo: RemoteRepo | null) =>
    typedName ?? (fromRepos && repo ? suggestRemoteName(repo.owner, taken) : '');
  const name = nameFor(selected);
  const nameError = (n: string) =>
    n ? (refNameError(n) ?? (taken.includes(n) ? 'dialogs.remote.exists' : null)) : null;
  const error = nameError(name);

  // Compte : d'après l'hôte de l'URL saisie (l'hébergeur reconnu tant qu'elle ne change pas).
  const target = remoteTarget(finalUrl, finalUrl === existing?.url ? existing.hosted : null);
  const chosen = useChosenAccount(dialog.path, target.host, dialog.name);
  // Astuce React : `null` = « pas encore touché » ; on suit alors le choix enregistré, qui
  // dépend de l'URL saisie, sans effet pour recopier l'état.
  const [picked, setPicked] = useState<string | null>(null);
  // Dépôt choisi dans la liste : le compte qui l'a listé, celui qui y a accès.
  const accountId = fromRepos ? (browser.accountId ?? '') : (picked ?? chosen);

  // Vérification de l'accès : liée à l'URL et au compte vérifiés (changer l'un ou l'autre
  // l'efface d'elle-même, sans effet).
  const [check, setCheck] = useState<RemoteCheckState | null>(null);
  const checkKey = `${finalUrl}\n${accountId}`;
  const shown = check?.key === checkKey ? check : null;
  const verify = async () => {
    const key = checkKey;
    setCheck({ key, status: 'checking' });
    try {
      const result = await backend.verifyRemote(dialog.path, finalUrl, accountId || undefined);
      setCheck({ key, status: 'ok', result });
    } catch (error) {
      setCheck({ key, status: 'error', message: errorText(error) });
    }
  };

  const save = async (remoteUrl: string, remoteName: string) => {
    onClose();
    const ok = await attempt(
      t(editing ? 'dialogs.remote.editFailed' : 'dialogs.remote.failed'),
      async () => {
        if (dialog.name) {
          await backend.updateRemote(
            dialog.path,
            dialog.name,
            remoteName,
            remoteUrl,
            splitPush ? pushUrl.trim() || null : null,
          );
        } else {
          await backend.addRemote(dialog.path, remoteName, remoteUrl);
        }
        return true;
      },
    );
    const host = remoteUrl === finalUrl ? target.host : remoteTarget(remoteUrl, null).host;
    if (ok && host) {
      // Un compte choisi avant de changer d'hôte dans l'URL ne s'applique plus.
      const { accounts, setRemoteAccount, moveRemoteAccount } = useAccounts.getState();
      const valid = accountsForHost(accounts, host).some((a) => a.id === accountId);
      if (dialog.name && dialog.name !== remoteName)
        moveRemoteAccount(dialog.path, dialog.name, null);
      setRemoteAccount(dialog.path, remoteName, host, valid ? accountId : null);
    }
    if (ok && !editing && makePrimary && remotes?.length) {
      await setPrimaryRemote(dialog.path, remoteName);
    }
    // Nouveau remote : ses branches sont récupérées aussitôt (le fetch recharge le dépôt).
    if (ok && !editing) await git.fetchRemote(dialog.path, remoteName);
    else await useRepos.getState().refresh(dialog.path);
  };

  // Astuce React : une ref garde la dernière version de `confirm` pour que `pick` reste la
  // même fonction d'un rendu à l'autre : les lignes (`memo`) ne se redessinent pas.
  const confirm = (repo: RemoteRepo) => {
    const repoName = nameFor(repo);
    if (repoName && !nameError(repoName)) void save(urlOf(repo), repoName);
  };
  const latest = useRef(confirm);
  useEffect(() => {
    latest.current = confirm;
  });
  const pick = useCallback<RepoPick>((repo, action) => {
    setSelected(repo);
    if (action === 'confirm') latest.current(repo);
  }, []);

  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={
        dialog.name
          ? t('dialogs.remote.editTitle', { name: dialog.name })
          : t('dialogs.remote.title')
      }
      icon={<Globe size={18} />}
      submit={dialog.name ? t('dialogs.remote.save') : t('dialogs.remote.submit')}
      valid={!!name && !error && !!finalUrl && (!dialog.name || !!existing)}
      width={editing ? 500 : 720}
      className={editing ? undefined : 'remote-dialog'}
      hint={fromRepos ? finalUrl : undefined}
      onSubmit={() => save(finalUrl, name)}
    >
      {!editing && (
        <div className="clone-top">
          <Segmented<RemoteSource>
            value={fromRepos ? 'repos' : 'url'}
            onChange={setSource}
            options={[
              { value: 'repos', label: t('dialogs.clone.myRepos') },
              { value: 'url', label: t('dialogs.clone.url') },
            ]}
          />
          {fromRepos && <RepoAccountBar browser={browser} onChange={() => setSelected(null)} />}
        </div>
      )}
      {fromRepos && (
        <RepoBrowser
          browser={browser}
          selected={selected?.fullName ?? null}
          onPick={pick}
          confirmLabel={t('dialogs.remote.addThis')}
          confirmIcon={Plus}
        />
      )}
      <div className={fromRepos ? 'remote-pick' : undefined}>
        <Field
          label={t('dialogs.remote.name')}
          help={t(
            error ??
              (dialog.name && name !== dialog.name
                ? 'dialogs.remote.renameHelp'
                : fromRepos && typedName === null && name
                  ? 'dialogs.remote.suggested'
                  : 'dialogs.remote.example'),
          )}
        >
          <input
            autoFocus={!fromRepos}
            className={`input mono${error ? ' invalid' : ''}`}
            value={name}
            onChange={(e) => setTypedName(e.target.value)}
            spellCheck={false}
            placeholder="upstream"
          />
        </Field>
        {fromRepos && (
          <Field label={t('dialogs.clone.protocol')}>
            <Segmented<RemoteProtocol>
              value={protocol}
              onChange={setProtocol}
              options={[
                { value: 'https', label: 'HTTPS', title: t('dialogs.clone.httpsTitle') },
                { value: 'ssh', label: 'SSH', title: t('dialogs.clone.sshTitle') },
              ]}
            />
          </Field>
        )}
      </div>
      {!fromRepos && (
        <Field label={t('dialogs.remote.url')} help={t('dialogs.remote.urlHelp')}>
          <input
            className="input mono"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            spellCheck={false}
            placeholder={t('dialogs.remote.urlPlaceholder')}
          />
        </Field>
      )}
      {dialog.name && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={splitPush}
              onChange={(e) => setSplitPush(e.target.checked)}
            />
            {t('dialogs.remote.pushUrlToggle')}
          </label>
          {splitPush && (
            <Field label={t('dialogs.remote.pushUrl')} help={t('dialogs.remote.pushUrlHelp')}>
              <input
                className="input mono"
                value={pushUrl}
                onChange={(e) => setPushUrl(e.target.value)}
                spellCheck={false}
                placeholder={url}
              />
            </Field>
          )}
        </>
      )}
      {!fromRepos && (
        <>
          <Field
            label={t('dialogs.remote.account')}
            help={
              !target.host ? (
                t('dialogs.remote.accountLocal')
              ) : (
                <>
                  {t('dialogs.remote.accountHelp', { host: target.host })}{' '}
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => useUi.getState().open({ kind: 'accounts' })}
                  >
                    {t('dialogs.remote.manageAccounts')}
                  </button>
                </>
              )
            }
          >
            <AccountPicker target={target} value={accountId} onChange={setPicked} />
          </Field>
          <div className="remote-verify">
            <button
              type="button"
              className="btn small"
              disabled={!finalUrl || shown?.status === 'checking'}
              onClick={() => void verify()}
            >
              {shown?.status === 'checking' ? (
                <Loader2 size={14} className="spinning" />
              ) : (
                <PlugZap size={14} />
              )}
              {t('dialogs.remote.verify')}
            </button>
            <span className="remote-verify-result" aria-live="polite">
              {shown?.status === 'checking' && (
                <span className="faint">{t('dialogs.remote.verifying')}</span>
              )}
              {shown?.status === 'ok' && (
                <span className="ok-text">
                  <CircleCheck size={14} />
                  {t('dialogs.remote.verified', {
                    branches: t('dialogs.remote.branchCount', { count: shown.result.branches }),
                    tags: t('dialogs.remote.tagCount', { count: shown.result.tags }),
                  })}
                  {shown.result.defaultBranch &&
                    ` · ${t('dialogs.remote.defaultBranch', { branch: shown.result.defaultBranch })}`}
                </span>
              )}
              {shown?.status === 'error' && (
                <span className="error-text">
                  <CircleAlert size={14} />
                  {shown.message}
                </span>
              )}
            </span>
          </div>
        </>
      )}
      {!editing && !!remotes?.length && (
        <label className="check" title={t('repo.primaryRemote.title')}>
          <input
            type="checkbox"
            checked={makePrimary}
            onChange={(e) => setMakePrimary(e.target.checked)}
          />
          {t('repo.primaryRemote.addOption')}
        </label>
      )}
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
  const [secondOption, setSecondOption] = useState(false);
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
        await dialog.onConfirm(option, secondOption);
      }}
    >
      <p className="confirm-message">{dialog.message}</p>
      {dialog.option && (
        <label className="check">
          <input type="checkbox" checked={option} onChange={(e) => setOption(e.target.checked)} />
          {dialog.option}
        </label>
      )}
      {dialog.secondOption && (
        <label className="check">
          <input
            type="checkbox"
            checked={secondOption}
            onChange={(e) => setSecondOption(e.target.checked)}
          />
          {dialog.secondOption}
        </label>
      )}
    </FormModal>
  );
}

/**
 * Branche distante suivie par une branche locale : liste filtrable des branches distantes
 * (même nom d'abord, puis les plus récentes), ou plus aucune. Astuce React : la liste triée
 * est dérivée des références du store avec `useMemo`, recalculée seulement quand elles
 * changent, pas à chaque frappe dans le filtre (qui ne fait que la restreindre).
 */
export function TrackingDialog({ dialog, open, onClose }: DialogProps<'tracking'>) {
  const t = useT();
  const refs = useRepos((s) => s.repos[dialog.path]?.refs);
  const gone = useRepos(
    (s) =>
      !!s.repos[dialog.path]?.refs.find((r) => r.kind === 'local' && r.shorthand === dialog.branch)
        ?.upstreamGone,
  );
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState<string | null>(dialog.upstream);
  const remotes = useMemo(() => {
    const leaf = (name: string) => name.slice(name.indexOf('/') + 1);
    return (refs ?? [])
      .filter((r) => r.kind === 'remote' && !r.shorthand.endsWith('/HEAD'))
      .sort(
        (a, b) =>
          Number(leaf(b.shorthand) === dialog.branch) -
            Number(leaf(a.shorthand) === dialog.branch) || (b.time ?? 0) - (a.time ?? 0),
      );
  }, [refs, dialog.branch]);
  const q = query.trim().toLowerCase();
  const shown = q ? remotes.filter((r) => r.shorthand.toLowerCase().includes(q)) : remotes;
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={t('dialogs.tracking.title', { branch: dialog.branch })}
      icon={<GitBranch size={18} />}
      submit={t(choice ? 'dialogs.tracking.submit' : 'dialogs.tracking.untrack')}
      valid={choice !== dialog.upstream}
      width={480}
      onSubmit={async () => {
        onClose();
        const done = await attempt(t('dialogs.tracking.failed'), async () => {
          await backend.setUpstream(dialog.path, dialog.branch, choice);
          return true;
        });
        if (done)
          notify.success(
            choice
              ? t('dialogs.tracking.done', { branch: dialog.branch, upstream: choice })
              : t('dialogs.tracking.undone', { branch: dialog.branch }),
            undefined,
            { path: dialog.path },
          );
        await useRepos.getState().refresh(dialog.path);
      }}
    >
      {dialog.upstream && gone && (
        <div className="tracking-gone">
          <TriangleAlert size={15} />
          <span>{t('dialogs.tracking.goneHint', { upstream: dialog.upstream })}</span>
        </div>
      )}
      <Field label={t('dialogs.tracking.remoteBranch')}>
        <input
          autoFocus
          className="input mono"
          placeholder={t('dialogs.tracking.filter')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          spellCheck={false}
        />
      </Field>
      <div className="tracking-list picker-list" role="listbox">
        <button
          type="button"
          role="option"
          aria-selected={choice === null}
          className={`picker-item${choice === null ? ' active' : ''}`}
          onClick={() => setChoice(null)}
        >
          <span className={`picker-check${choice === null ? ' on' : ''}`}>
            {choice === null && <Check size={11} strokeWidth={3} />}
          </span>
          <span className="muted">{t('dialogs.tracking.none')}</span>
        </button>
        {shown.map((r) => (
          <button
            key={r.name}
            type="button"
            role="option"
            aria-selected={choice === r.shorthand}
            className={`picker-item${choice === r.shorthand ? ' active' : ''}`}
            onClick={() => setChoice(r.shorthand)}
            onDoubleClick={() => setChoice(r.shorthand)}
          >
            <span className={`picker-check${choice === r.shorthand ? ' on' : ''}`}>
              {choice === r.shorthand && <Check size={11} strokeWidth={3} />}
            </span>
            <span className="mono ellipsis grow">{r.shorthand}</span>
            {r.shorthand === dialog.upstream && (
              <span className="badge">{t('dialogs.tracking.current')}</span>
            )}
          </button>
        ))}
        {!shown.length && <div className="tracking-empty muted">{t('dialogs.tracking.empty')}</div>}
      </div>
    </FormModal>
  );
}

/**
 * Terminer une branche Git Flow depuis son menu (barre latérale, graphe) : où elle sera
 * mergée, le tag d'une release ou d'un hotfix, et la garder ou non. La même chose, pour
 * toutes les branches en cours, dans Paramètres du dépôt › Git Flow.
 */
export function FlowFinishDialog({ dialog, open, onClose }: DialogProps<'flow-finish'>) {
  const t = useT();
  const config = useRepos((s) => s.repos[dialog.path]?.flow);
  const kind = config ? flowKindOf(config, dialog.branch) : null;
  const tagged = !!kind && isTaggedKind(kind);
  const version = config && kind ? dialog.branch.slice(config.prefixes[kind].length) : '';
  const [tagMessage, setTagMessage] = useState(() =>
    tagged && config?.tag ? t('dialogs.flow.tagPlaceholder', { version }) : '',
  );
  const [keepBranch, setKeepBranch] = useState(config?.keepBranches ?? false);
  if (!config || !kind || kind === 'support') return null;
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={t(`dialogs.flow.finishKind.${kind}`)}
      icon={<GitMerge size={18} />}
      submit={t('dialogs.flow.finishAndMerge')}
      valid
      focusSubmit={!tagged}
      onSubmit={() => {
        onClose();
        void git.flowFinish(dialog.path, kind, dialog.branch, {
          tagMessage: tagged ? tagMessage.trim() || undefined : undefined,
          keepBranch,
        });
      }}
    >
      <p className="dialog-lead">{t(`dialogs.flow.desc.${kind}`)}</p>
      <div className="flow-route">
        <span className="ref-pill mono">{dialog.branch}</span>
        <ArrowRight size={14} className="faint" />
        {tagged && <span className="ref-pill mono">{config.master}</span>}
        <span className="ref-pill mono">{config.develop}</span>
      </div>
      {tagged && (
        <Field
          label={t('dialogs.flow.tagMessage')}
          help={t('dialogs.flow.tagHelp', { tag: `${config.versionTag}${version}` })}
        >
          <input
            autoFocus
            className="input"
            value={tagMessage}
            onChange={(e) => setTagMessage(e.target.value)}
            placeholder={t('dialogs.flow.tagPlaceholder', { version })}
          />
        </Field>
      )}
      <label className="check">
        <input
          type="checkbox"
          checked={keepBranch}
          onChange={(e) => setKeepBranch(e.target.checked)}
        />
        {t('dialogs.flow.keepBranch')}
      </label>
    </FormModal>
  );
}
