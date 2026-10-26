import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, FileKey, FolderOpen, KeyRound, Plus, Trash2, Upload, X } from 'lucide-react';
import { useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { Account, SshKey } from '../../lib/types';
import { appLog, errorForLog } from '../../lib/appLog';
import { openLink } from '../../lib/openLink';
import { accountInput, useAccounts } from '../../store/accounts';
import { attempt, errorText, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { openMenuBelow } from '../Menu';
import { Empty, Field, Segmented, Spinner } from '../ui';
import { ProviderMark } from './common';

type Mode = 'create' | 'import';

/** Nom affiché d'une clé : fichier de la clé privée. */
const keyName = (key: SshKey) => key.path.split(/[\\/]/).pop() ?? key.path;

/** Copie la clé publique (presse-papier du système) ; `true` si c'est fait. */
async function copyKey(key: SshKey, failed: string) {
  try {
    await backend.writeClipboard(key.publicKey);
    return true;
  } catch (e) {
    notify.error(failed, e);
    return false;
  }
}

/**
 * Réglages › Clés SSH : ajout en haut (créer une clé ed25519 ou ajouter une clé existante),
 * puis la liste des clés (~/.ssh et clés ajoutées d'ailleurs), à copier ou envoyer à GitHub.
 */
export function SshKeysSettings({
  keys,
  reload,
}: {
  keys: SshKey[] | null;
  reload: () => Promise<void>;
}) {
  const t = useT();
  const [mode, setMode] = useState<Mode>('create');
  // Clé dont la copie vient de réussir (coche quelques instants).
  const [copied, setCopied] = useState<string | null>(null);
  // Clé ajoutée ou créée à l'instant : mise en évidence dans la liste.
  const [fresh, setFresh] = useState<string | null>(null);

  const flashCopied = (path: string) => {
    setCopied(path);
    setTimeout(() => setCopied((c) => (c === path ? null : c)), 1600);
  };

  /** Après une création ou un ajout : liste relue, clé mise en évidence, copie demandée. */
  const added = async (key: SshKey, copy: boolean) => {
    await reload();
    setFresh(key.path);
    if (copy && (await copyKey(key, t('dialogs.ssh.copyFailed')))) {
      flashCopied(key.path);
      notify.flash(t('dialogs.ssh.copiedToClipboard'));
    }
  };

  return (
    <div className="ssh-page">
      <section className="ssh-add">
        <div className="ssh-add-head">
          <h3>{t('dialogs.ssh.addTitle')}</h3>
          <Segmented<Mode>
            value={mode}
            onChange={setMode}
            options={[
              { value: 'create', label: t('dialogs.ssh.modeCreate') },
              { value: 'import', label: t('dialogs.ssh.modeImport') },
            ]}
          />
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={mode}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -3 }}
            transition={{ duration: 0.14 }}
          >
            {mode === 'create' ? <NewKeyForm onAdded={added} /> : <ImportKeyForm onAdded={added} />}
          </motion.div>
        </AnimatePresence>
      </section>

      <div className="ssh-list-title">
        {t('dialogs.ssh.listTitle')}
        {keys && <span className="badge">{keys.length}</span>}
      </div>
      <div className="ssh-keys">
        {keys === null ? (
          <div className="list-placeholder">
            <Spinner size={16} /> {t('dialogs.ssh.reading')}
          </div>
        ) : keys.length === 0 ? (
          <Empty icon={<KeyRound size={28} />} title={t('dialogs.ssh.none')}>
            {t('dialogs.ssh.noneBody')}
          </Empty>
        ) : (
          keys.map((key) => (
            <KeyRow
              key={key.path}
              sshKey={key}
              copied={copied === key.path}
              fresh={fresh === key.path}
              onCopied={flashCopied}
              onForget={reload}
            />
          ))
        )}
      </div>
    </div>
  );
}

function KeyRow({
  sshKey: key,
  copied,
  fresh,
  onCopied,
  onForget,
}: {
  sshKey: SshKey;
  copied: boolean;
  fresh: boolean;
  onCopied: (path: string) => void;
  onForget: () => Promise<void>;
}) {
  const t = useT();
  const accounts = useAccounts((s) => s.accounts);
  const githubAccounts = accounts.filter((a) => a.provider === 'github');

  // Suppression définitive (clé privée et `.pub`) : les comptes qui l'utilisent sont nommés
  // dans la confirmation, et n'ont plus de clé associée ensuite.
  const remove = () => {
    const usedBy = accounts.filter((a) => a.sshKeyPath === key.path).map((a) => a.label);
    confirm({
      title: t('dialogs.ssh.deleteTitle', { name: keyName(key) }),
      message: [
        t('dialogs.ssh.deleteMessage', { path: key.path }),
        usedBy.length > 0 && t('dialogs.ssh.deleteUsedBy', { accounts: usedBy.join(', ') }),
      ]
        .filter(Boolean)
        .join(' '),
      confirm: t('dialogs.ssh.deleteConfirm'),
      danger: true,
      onConfirm: async () => {
        const unlinked = await attempt(t('dialogs.ssh.deleteFailed'), () =>
          backend.deleteSshKey(key.path),
        );
        if (!unlinked) return;
        notify.success(
          t('dialogs.ssh.deleted'),
          unlinked.length
            ? t('dialogs.ssh.deletedUnlinked', { accounts: unlinked.join(', ') })
            : keyName(key),
        );
        if (unlinked.length) await useAccounts.getState().load();
        await onForget();
      },
    });
  };

  // Ajout refusé (portée `write:public_key` absente du jeton, organisation…) : on propose
  // de le faire à la main sur GitHub, la clé publique déjà dans le presse-papier.
  const upload = async (account: Account) => {
    const title = `Gitsune — ${key.comment || keyName(key)}`;
    try {
      await backend.uploadSshKey(account.id, key.path, title);
    } catch (error) {
      appLog.warn(`ajout de la clé SSH à GitHub : ${errorForLog(error)}`);
      const host = account.host && account.host !== 'github.com' ? account.host : 'github.com';
      confirm({
        title: t('dialogs.ssh.uploadFailed'),
        message: t('dialogs.ssh.openGithubMessage', { error: errorText(error) }),
        confirm: t('dialogs.ssh.openGithub'),
        onConfirm: async () => {
          if (await copyKey(key, t('dialogs.ssh.copyFailed'))) onCopied(key.path);
          await openLink(`https://${host}/settings/ssh/new`);
        },
      });
      return;
    }
    // Compte sans clé : celle-ci lui est associée, sinon Gitsune ne l'essaierait pas
    // forcément pour ses dépôts SSH (seules les clés usuelles de ~/.ssh le sont toujours).
    let linked = false;
    if (!account.sshKeyPath) {
      linked = !!(await attempt(t('dialogs.ssh.linkFailed'), () =>
        useAccounts.getState().save({ ...accountInput(account), sshKeyPath: key.path }),
      ));
    }
    notify.success(
      t('dialogs.ssh.uploaded'),
      [
        `${account.label} (${account.username})`,
        linked && t('dialogs.ssh.linked'),
        t('dialogs.ssh.ssoHint'),
      ]
        .filter(Boolean)
        .join('. '),
    );
  };

  return (
    <div className={`ssh-key${fresh ? ' fresh' : ''}`}>
      <KeyRound size={18} className="ssh-key-icon" />
      <div className="ssh-key-text">
        <div className="ssh-key-name">
          {keyName(key)}
          <span className="badge">{key.kind}</span>
          {key.imported && (
            <span className="badge info" title={key.path}>
              {t('dialogs.ssh.importedBadge')}
            </span>
          )}
        </div>
        {key.comment && <div className="muted ellipsis">{key.comment}</div>}
        {key.imported && <div className="faint mono ellipsis ssh-path">{key.path}</div>}
        <div className="faint mono ellipsis ssh-fingerprint" title={key.fingerprint}>
          {key.fingerprint}
        </div>
      </div>
      <button
        type="button"
        className={`btn small${copied ? ' ok' : ''}`}
        title={t('dialogs.ssh.copyHint')}
        onClick={async () => {
          if (await copyKey(key, t('dialogs.ssh.copyFailed'))) onCopied(key.path);
        }}
      >
        {copied ? <Check size={13} /> : <Copy size={13} />}
        {t(copied ? 'dialogs.ssh.copied' : 'dialogs.ssh.copy')}
      </button>
      {githubAccounts.length > 0 && (
        <button
          type="button"
          className="btn small"
          onClick={(e) =>
            githubAccounts.length === 1
              ? void upload(githubAccounts[0])
              : openMenuBelow(
                  e.currentTarget,
                  githubAccounts.map((a) => ({
                    label: `${a.label} (${a.username})`,
                    icon: <ProviderMark provider="github" size={16} />,
                    onClick: () => void upload(a),
                  })),
                )
          }
        >
          <Upload size={13} />
          {t('dialogs.ssh.toGithub')}
        </button>
      )}
      {key.imported && (
        <button
          type="button"
          className="icon-btn small"
          title={t('dialogs.ssh.forget')}
          aria-label={t('dialogs.ssh.forget')}
          onClick={async () => {
            const ok = await attempt(t('dialogs.ssh.forgetFailed'), async () => {
              await backend.forgetSshKey(key.path);
              return true;
            });
            if (ok) await onForget();
          }}
        >
          <X size={14} />
        </button>
      )}
      <button
        type="button"
        className="icon-btn small danger"
        title={t('dialogs.ssh.delete')}
        aria-label={t('dialogs.ssh.delete')}
        onClick={remove}
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}

/** Case « copier la clé publique » des deux formulaires (cochée par défaut). */
function CopyOption({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const t = useT();
  return (
    <label className="check">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      {t('dialogs.ssh.copyAfter')}
    </label>
  );
}

function NewKeyForm({ onAdded }: { onAdded: (key: SshKey, copy: boolean) => Promise<void> }) {
  const t = useT();
  const accounts = useAccounts((s) => s.accounts);
  const [name, setName] = useState('id_ed25519_gitsune');
  const [comment, setComment] = useState(accounts.find((a) => a.email)?.email ?? '');
  const [passphrase, setPassphrase] = useState('');
  const [again, setAgain] = useState('');
  const [copy, setCopy] = useState(true);
  const [busy, setBusy] = useState(false);
  const mismatch = !!again && passphrase !== again;
  const nameError = /[\\/\s]/.test(name) ? t('dialogs.ssh.fileNameError') : null;

  return (
    <form
      className="ssh-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (mismatch || nameError || !name) return;
        setBusy(true);
        const key = await attempt(t('dialogs.ssh.createFailed'), () =>
          backend.generateSshKey(name, comment, passphrase),
        );
        setBusy(false);
        if (key) {
          notify.success(t('dialogs.ssh.created'), key.path);
          setPassphrase('');
          setAgain('');
          await onAdded(key, copy);
        }
      }}
    >
      <div className="ssh-form-grid">
        <Field label={t('dialogs.ssh.fileName')} help={nameError ?? t('dialogs.ssh.fileNameHelp')}>
          <input
            className={`input mono${nameError ? ' invalid' : ''}`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            spellCheck={false}
          />
        </Field>
        <Field label={t('dialogs.ssh.comment')} help={t('dialogs.ssh.commentHelp')}>
          <input className="input" value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
        <Field label={t('dialogs.ssh.passphrase')} help={t('dialogs.ssh.passphraseHelp')}>
          <input
            className="input"
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            autoComplete="new-password"
          />
        </Field>
        <Field
          label={t('dialogs.ssh.confirm')}
          help={mismatch ? t('dialogs.ssh.mismatch') : undefined}
        >
          <input
            className={`input${mismatch ? ' invalid' : ''}`}
            type="password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
            autoComplete="new-password"
          />
        </Field>
      </div>
      <div className="ssh-form-actions">
        <CopyOption on={copy} onChange={setCopy} />
        <span className="grow" />
        <button
          type="submit"
          className="btn primary"
          disabled={busy || mismatch || !!nameError || !name}
        >
          {busy ? <Spinner size={13} /> : <KeyRound size={15} />}
          {t('dialogs.ssh.create')}
        </button>
      </div>
    </form>
  );
}

/** Clé existante ailleurs que dans ~/.ssh : son emplacement est retenu, rien n'est copié. */
function ImportKeyForm({ onAdded }: { onAdded: (key: SshKey, copy: boolean) => Promise<void> }) {
  const t = useT();
  const [path, setPath] = useState('');
  const [copy, setCopy] = useState(true);
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    const file = await backend.pickPublicKey(t('dialogs.ssh.pickTitle'));
    if (file) setPath(file);
  };

  return (
    <form
      className="ssh-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!path.trim()) return;
        setBusy(true);
        const key = await attempt(t('dialogs.ssh.importFailed'), () =>
          backend.importSshKey(path.trim()),
        );
        setBusy(false);
        if (key) {
          notify.success(t('dialogs.ssh.imported'), key.path);
          setPath('');
          await onAdded(key, copy);
        }
      }}
    >
      <Field label={t('dialogs.ssh.importFile')} help={t('dialogs.ssh.importHelp')}>
        <div className="input-row">
          <div className="input-icon grow">
            <FileKey size={15} />
            <input
              className="input mono"
              value={path}
              onChange={(e) => setPath(e.target.value)}
              placeholder={t('dialogs.ssh.importPlaceholder')}
              spellCheck={false}
            />
          </div>
          <button type="button" className="btn" onClick={() => void pick()}>
            <FolderOpen size={15} />
            {t('dialogs.ssh.browse')}
          </button>
        </div>
      </Field>
      <div className="ssh-form-actions">
        <CopyOption on={copy} onChange={setCopy} />
        <span className="grow" />
        <button type="submit" className="btn primary" disabled={busy || !path.trim()}>
          {busy ? <Spinner size={13} /> : <Plus size={15} />}
          {t('dialogs.ssh.import')}
        </button>
      </div>
    </form>
  );
}
