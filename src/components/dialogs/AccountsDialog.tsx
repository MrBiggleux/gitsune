import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CircleAlert,
  Copy,
  ExternalLink,
  KeyRound,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  UserRound,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { backend } from '../../lib/backend';
import type { Account, AccountCheck, AccountInput, ProviderKind, SshKey } from '../../lib/types';
import { PROVIDERS, useAccounts } from '../../store/accounts';
import { attempt, errorText, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { openMenuBelow } from '../Menu';
import { Avatar, Empty, Field, Modal, Segmented, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';
import { AccountAvatar, ProviderMark } from './common';

type Tab = 'accounts' | 'ssh';

export function AccountsDialog({ dialog, open, onClose }: DialogProps<'accounts'>) {
  const [tab, setTab] = useState<Tab>(dialog.tab ?? 'accounts');
  const [keys, setKeys] = useState<SshKey[] | null>(null);

  const reloadKeys = () =>
    backend.sshKeys().then(setKeys, (e) => {
      setKeys([]);
      notify.error('Lecture des clés SSH impossible', e);
    });

  useEffect(() => {
    void reloadKeys();
  }, []);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Comptes et clés SSH"
      icon={<UserRound size={18} />}
      width={860}
      className="accounts-dialog"
    >
      <div className="accounts-top">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'accounts', label: 'Comptes' },
            { value: 'ssh', label: 'Clés SSH' },
          ]}
        />
        <span className="secure-note">
          <ShieldCheck size={14} />
          Jetons et phrases de passe chiffrés dans le trousseau du système (Windows Credential
          Manager, Trousseau macOS, Secret Service) — jamais dans un fichier.
        </span>
      </div>
      {tab === 'accounts' ? (
        <AccountsTab initial={dialog.accountId} keys={keys ?? []} />
      ) : (
        <SshTab keys={keys} reload={reloadKeys} />
      )}
    </Modal>
  );
}

/* ── Comptes ─────────────────────────────────────────────────────────────── */

const blankInput = (provider: ProviderKind = 'github'): AccountInput => ({
  provider,
  label: '',
  host: PROVIDERS[provider].host,
  username: '',
  email: null,
  organization: null,
  sshKeyPath: null,
});

const toInput = (a: Account): AccountInput => ({
  id: a.id,
  provider: a.provider,
  label: a.label,
  host: a.host,
  username: a.username,
  email: a.email,
  organization: a.organization,
  sshKeyPath: a.sshKeyPath,
});

/** Page où créer un jeton, selon l'hébergeur. */
function tokenUrl(input: AccountInput): string | null {
  switch (input.provider) {
    case 'github':
      return input.host && input.host !== 'github.com'
        ? `https://${input.host}/settings/tokens`
        : 'https://github.com/settings/tokens?type=beta';
    case 'azure':
      return input.organization
        ? `https://dev.azure.com/${input.organization}/_usersSettings/tokens`
        : null;
    case 'gitlab':
      return `https://${input.host || 'gitlab.com'}/-/user_settings/personal_access_tokens`;
    case 'bitbucket':
      return 'https://bitbucket.org/account/settings/app-passwords/';
    default:
      return null;
  }
}

function AccountsTab({ initial, keys }: { initial?: string; keys: SshKey[] }) {
  const { accounts, loaded, load, save, remove } = useAccounts();
  const [selectedId, setSelectedId] = useState<string | null>(initial ?? null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  const selected = creating
    ? null
    : (accounts.find((a) => a.id === selectedId) ?? accounts[0] ?? null);
  const showForm = creating || !!selected;

  return (
    <div className="accounts-layout">
      <aside className="accounts-list">
        {accounts.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`account-row${selected?.id === a.id ? ' selected' : ''}`}
            onClick={() => {
              setCreating(false);
              setSelectedId(a.id);
            }}
          >
            <AccountAvatar account={a} size={30} />
            <span className="account-row-text">
              <span className="account-row-label">
                {a.label || a.username}
                {a.hasToken && (
                  <span className="badge ok" title="Jeton dans le trousseau">
                    <KeyRound size={10} /> jeton
                  </span>
                )}
              </span>
              <span className="account-row-sub ellipsis">
                {a.username} · {a.host}
              </span>
            </span>
          </button>
        ))}
        <button
          type="button"
          className={`account-row add${creating || !accounts.length ? ' selected' : ''}`}
          onClick={() => setCreating(true)}
        >
          <span className="add-icon">
            <Plus size={16} />
          </span>
          <span className="account-row-label">Ajouter un compte</span>
        </button>
      </aside>
      <div className="accounts-form">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={creating || !showForm ? 'new' : selected?.id}
            initial={{ opacity: 0, x: 8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -8 }}
            transition={{ duration: 0.14 }}
          >
            <AccountForm
              account={showForm ? selected : null}
              keys={keys}
              onSaved={(a) => {
                setCreating(false);
                setSelectedId(a.id);
              }}
              save={save}
              onDelete={(a) =>
                confirm({
                  title: `Supprimer le compte « ${a.label || a.username} » ?`,
                  message:
                    'Le compte et son jeton (trousseau) seront supprimés. Les dépôts clonés ne sont pas touchés.',
                  confirm: 'Supprimer',
                  danger: true,
                  onConfirm: async () => {
                    await attempt('Suppression impossible', () => remove(a.id));
                    setSelectedId(null);
                  },
                })
              }
            />
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function AccountForm({
  account,
  keys,
  save,
  onSaved,
  onDelete,
}: {
  account: Account | null;
  keys: SshKey[];
  save: (input: AccountInput) => Promise<Account>;
  onSaved: (account: Account) => void;
  onDelete: (account: Account) => void;
}) {
  const [input, setInput] = useState<AccountInput>(account ? toInput(account) : blankInput());
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState<AccountCheck | 'checking' | null>(null);

  const set = (patch: Partial<AccountInput>) => setInput((i) => ({ ...i, ...patch }));
  const provider = PROVIDERS[input.provider];
  const link = tokenUrl(input);
  const valid =
    !!input.host.trim() &&
    !!input.username.trim() &&
    (input.provider !== 'azure' || !!input.organization?.trim());

  const submit = async (removeToken = false) => {
    setSaving(true);
    try {
      const saved = await save({
        ...input,
        label: input.label.trim() || input.username.trim(),
        host: input.host.trim(),
        username: input.username.trim(),
        email: input.email?.trim() || null,
        organization: input.organization?.trim() || null,
        ...(removeToken ? { token: '' } : token ? { token } : {}),
      });
      setToken('');
      notify.success(account ? 'Compte enregistré' : 'Compte ajouté', saved.label);
      onSaved(saved);
    } catch (e) {
      notify.error('Enregistrement impossible', e);
    } finally {
      setSaving(false);
    }
  };

  const verify = async () => {
    if (!account) return;
    setCheck('checking');
    try {
      setCheck(await backend.checkAccount(account.id));
    } catch (e) {
      setCheck({ ok: false, username: null, name: null, avatarUrl: null, error: errorText(e) });
    }
  };

  return (
    <div className="account-form">
      <Field label="Hébergeur">
        <div className="provider-grid">
          {(Object.keys(PROVIDERS) as ProviderKind[]).map((p) => (
            <button
              key={p}
              type="button"
              className={`provider-option${input.provider === p ? ' selected' : ''}`}
              onClick={() =>
                set({
                  provider: p,
                  host:
                    !input.host || input.host === PROVIDERS[input.provider].host
                      ? PROVIDERS[p].host
                      : input.host,
                })
              }
            >
              <ProviderMark provider={p} size={20} />
              {PROVIDERS[p].name}
            </button>
          ))}
        </div>
      </Field>
      <div className="form-grid">
        <Field label="Libellé" help="Ex. Perso, Travail">
          <input
            className="input"
            value={input.label}
            onChange={(e) => set({ label: e.target.value })}
            placeholder={input.username || 'Perso'}
          />
        </Field>
        <Field
          label="Hôte"
          help={input.provider === 'github' ? 'GitHub Enterprise : votre hôte' : undefined}
        >
          <input
            className="input mono"
            value={input.host}
            onChange={(e) => set({ host: e.target.value })}
            placeholder="git.exemple.com"
            spellCheck={false}
          />
        </Field>
        <Field label="Utilisateur">
          <input
            className="input"
            value={input.username}
            onChange={(e) => set({ username: e.target.value })}
            spellCheck={false}
          />
        </Field>
        <Field
          label="Email de signature"
          help="Facultatif : auteur des commits faits avec ce compte"
        >
          <input
            className="input"
            type="email"
            value={input.email ?? ''}
            onChange={(e) => set({ email: e.target.value })}
            spellCheck={false}
          />
        </Field>
        {input.provider === 'azure' && (
          <Field label="Organisation" help="dev.azure.com/<organisation>">
            <input
              className="input mono"
              value={input.organization ?? ''}
              onChange={(e) => set({ organization: e.target.value })}
              spellCheck={false}
            />
          </Field>
        )}
        <Field label="Clé SSH" help="Sinon : agent SSH, puis clés usuelles de ~/.ssh">
          <select
            className="select"
            value={input.sshKeyPath ?? ''}
            onChange={(e) => set({ sshKeyPath: e.target.value || null })}
          >
            <option value="">Automatique</option>
            {keys.map((k) => (
              <option key={k.path} value={k.path.replace(/\.pub$/, '')}>
                {k.path
                  .split(/[\\/]/)
                  .pop()
                  ?.replace(/\.pub$/, '')}{' '}
                — {k.comment || k.kind}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <Field
        label="Jeton d’accès"
        help={
          <>
            {provider.tokenHelp}{' '}
            {link && (
              <button type="button" className="link-btn" onClick={() => void backend.openUrl(link)}>
                Créer un jeton <ExternalLink size={11} />
              </button>
            )}
          </>
        }
      >
        <div className="input-row">
          <input
            className="input mono"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={
              account?.hasToken ? '••••••••  enregistré dans le trousseau' : 'Coller le jeton'
            }
            autoComplete="off"
            spellCheck={false}
          />
          {account?.hasToken && (
            <button
              type="button"
              className="btn ghost"
              disabled={saving}
              onClick={() => void submit(true)}
              title="Retirer le jeton du trousseau"
            >
              <Trash2 size={14} />
              Retirer
            </button>
          )}
        </div>
      </Field>

      <AnimatePresence>
        {check && (
          <motion.div
            className={`check-result${check !== 'checking' && !check.ok ? ' error' : ''}`}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            {check === 'checking' ? (
              <>
                <Spinner size={14} /> Vérification…
              </>
            ) : check.ok ? (
              <>
                <Avatar
                  name={check.name ?? check.username ?? '?'}
                  url={check.avatarUrl}
                  size={24}
                />
                <span>
                  Connecté en tant que <strong>{check.name ?? check.username}</strong>
                  {check.name && check.username && (
                    <span className="faint"> ({check.username})</span>
                  )}
                </span>
                <Check size={16} className="ok-icon" />
              </>
            ) : (
              <>
                <CircleAlert size={16} />
                <span>{check.error ?? 'Échec de la connexion'}</span>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="form-actions">
        {account && (
          <button type="button" className="btn ghost danger-text" onClick={() => onDelete(account)}>
            <Trash2 size={14} />
            Supprimer
          </button>
        )}
        <span className="grow" />
        {account && (
          <button
            type="button"
            className="btn"
            onClick={() => void verify()}
            disabled={check === 'checking'}
          >
            <ShieldCheck size={15} />
            Vérifier
          </button>
        )}
        <button
          type="button"
          className="btn primary"
          disabled={!valid || saving}
          onClick={() => void submit()}
        >
          {saving ? <Spinner size={13} /> : <Check size={15} />}
          {account ? 'Enregistrer' : 'Ajouter le compte'}
        </button>
      </div>
    </div>
  );
}

/* ── Clés SSH ────────────────────────────────────────────────────────────── */

function SshTab({ keys, reload }: { keys: SshKey[] | null; reload: () => Promise<void> }) {
  const accounts = useAccounts((s) => s.accounts);
  const githubAccounts = accounts.filter((a) => a.provider === 'github');
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (key: SshKey) => {
    try {
      await navigator.clipboard.writeText(key.publicKey);
      setCopied(key.path);
      setTimeout(() => setCopied((c) => (c === key.path ? null : c)), 1600);
    } catch (e) {
      notify.error('Copie impossible', e);
    }
  };

  const upload = (key: SshKey, account: Account) =>
    attempt('Ajout de la clé impossible', async () => {
      const title = `Gitsune — ${key.comment || key.path.split(/[\\/]/).pop()}`;
      await backend.uploadSshKey(account.id, key.path, title);
      notify.success('Clé ajoutée à GitHub', `${account.label} (${account.username})`);
    });

  return (
    <div className="ssh-layout">
      <div className="ssh-keys">
        {keys === null ? (
          <div className="list-placeholder">
            <Spinner size={16} /> Lecture de ~/.ssh…
          </div>
        ) : keys.length === 0 ? (
          <Empty icon={<KeyRound size={28} />} title="Aucune clé SSH">
            Créez une clé ed25519 ci-contre : elle servira aux opérations SSH sans jamais vous
            redemander de mot de passe.
          </Empty>
        ) : (
          keys.map((k) => (
            <div key={k.path} className="ssh-key">
              <KeyRound size={18} className="ssh-key-icon" />
              <div className="ssh-key-text">
                <div className="ssh-key-name">
                  {k.path
                    .split(/[\\/]/)
                    .pop()
                    ?.replace(/\.pub$/, '')}
                  <span className="badge">{k.kind}</span>
                </div>
                {k.comment && <div className="muted ellipsis">{k.comment}</div>}
                <div className="faint mono ellipsis ssh-fingerprint" title={k.fingerprint}>
                  {k.fingerprint}
                </div>
              </div>
              <button type="button" className="btn small" onClick={() => void copy(k)}>
                {copied === k.path ? <Check size={13} /> : <Copy size={13} />}
                {copied === k.path ? 'Copiée' : 'Copier'}
              </button>
              {githubAccounts.length > 0 && (
                <button
                  type="button"
                  className="btn small"
                  onClick={(e) =>
                    githubAccounts.length === 1
                      ? void upload(k, githubAccounts[0])
                      : openMenuBelow(
                          e.currentTarget,
                          githubAccounts.map((a) => ({
                            label: `${a.label} (${a.username})`,
                            icon: <ProviderMark provider="github" size={16} />,
                            onClick: () => void upload(k, a),
                          })),
                        )
                  }
                >
                  <Upload size={13} />
                  Ajouter à GitHub
                </button>
              )}
            </div>
          ))
        )}
      </div>
      <NewKeyForm onCreated={reload} />
    </div>
  );
}

function NewKeyForm({ onCreated }: { onCreated: () => Promise<void> }) {
  const accounts = useAccounts((s) => s.accounts);
  const [name, setName] = useState('id_ed25519_gitsune');
  const [comment, setComment] = useState(accounts.find((a) => a.email)?.email ?? '');
  const [passphrase, setPassphrase] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = !!again && passphrase !== again;
  const nameError = /[\\/\s]/.test(name) ? 'Un simple nom de fichier, sans espace' : null;

  return (
    <form
      className="ssh-new"
      onSubmit={async (e) => {
        e.preventDefault();
        if (mismatch || nameError || !name) return;
        setBusy(true);
        const key = await attempt('Création de la clé impossible', () =>
          backend.generateSshKey(name, comment, passphrase),
        );
        setBusy(false);
        if (key) {
          notify.success('Clé SSH créée', key.path);
          setPassphrase('');
          setAgain('');
          await onCreated();
        }
      }}
    >
      <h3>Nouvelle clé ed25519</h3>
      <Field label="Nom du fichier" help={nameError ?? 'Créée dans ~/.ssh'}>
        <input
          className={`input mono${nameError ? ' invalid' : ''}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          spellCheck={false}
        />
      </Field>
      <Field label="Commentaire" help="Généralement votre adresse email">
        <input className="input" value={comment} onChange={(e) => setComment(e.target.value)} />
      </Field>
      <Field label="Phrase de passe" help="Recommandée ; gardée dans le trousseau du système">
        <input
          className="input"
          type="password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          autoComplete="new-password"
        />
      </Field>
      <Field label="Confirmation" help={mismatch ? 'Les deux phrases diffèrent' : undefined}>
        <input
          className={`input${mismatch ? ' invalid' : ''}`}
          type="password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          autoComplete="new-password"
        />
      </Field>
      <button
        type="submit"
        className="btn primary"
        disabled={busy || mismatch || !!nameError || !name}
      >
        {busy ? <Spinner size={13} /> : <KeyRound size={15} />}
        Créer la clé
      </button>
    </form>
  );
}
