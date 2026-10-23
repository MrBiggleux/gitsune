import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CircleAlert,
  Copy,
  ExternalLink,
  KeyRound,
  Plus,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { t as translate, useT } from '../../i18n';
import { isEngineError } from '../../i18n/errors';
import { backend } from '../../lib/backend';
import { openLink } from '../../lib/openLink';
import type { Account, AccountCheck, AccountInput, ProviderKind, SshKey } from '../../lib/types';
import {
  PROVIDERS,
  providerName,
  tokenHelp,
  tokenSettingsUrl,
  useAccounts,
} from '../../store/accounts';
import { useIdentity } from '../../store/identity';
import { attempt, errorText, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { openMenu, openMenuBelow } from '../Menu';
import { Avatar, Empty, Field, Segmented, Setting, Spinner, Switch } from '../ui';
import { AccountAvatar, ProviderMark } from './common';

export type AccountsTab = 'accounts' | 'ssh';
type Tab = AccountsTab;

/**
 * Comptes et clés SSH : section « Comptes » des Réglages (les commandes « Comptes » ouvrent
 * les Réglages sur cette section).
 */
export function AccountsSettings({
  accountId,
  initialTab,
}: {
  accountId?: string;
  initialTab?: Tab;
}) {
  const t = useT();
  const [tab, setTab] = useState<Tab>(initialTab ?? 'accounts');
  const [refreshing, setRefreshing] = useState(false);
  const [keys, setKeys] = useState<SshKey[] | null>(null);

  // Hors rendu : `translate` lit la langue courante (pas de dépendance pour l'effet).
  const reloadKeys = () =>
    backend.sshKeys().then(setKeys, (e) => {
      setKeys([]);
      notify.error(translate('dialogs.accounts.sshReadFailed'), e);
    });

  useEffect(() => {
    void reloadKeys();
  }, []);

  // Relit le profil de tous les comptes (avatar, identifiant, adresse publique).
  const refreshAll = async () => {
    setRefreshing(true);
    const { accounts, refreshInfo } = useAccounts.getState();
    let failed = 0;
    for (const a of accounts) {
      const check = await refreshInfo(a.id).catch(() => null);
      if (!check?.ok) failed++;
    }
    setRefreshing(false);
    if (failed) notify.error(t('dialogs.accounts.refreshSomeFailed', { count: failed }));
    else notify.success(t('dialogs.accounts.refreshedAll'));
  };

  return (
    <div className="accounts-settings">
      <div className="accounts-top">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'accounts', label: t('dialogs.accounts.tabAccounts') },
            { value: 'ssh', label: t('dialogs.accounts.tabSsh') },
          ]}
        />
        <span className="secure-note">
          <ShieldCheck size={14} />
          {t('dialogs.accounts.secure')}
        </span>
        {tab === 'accounts' && (
          <button
            type="button"
            className="btn small"
            disabled={refreshing}
            onClick={() => void refreshAll()}
            title={t('dialogs.accounts.refreshAllTitle')}
          >
            {refreshing ? <Spinner /> : <RefreshCw size={14} />}
            {t('dialogs.accounts.refreshAll')}
          </button>
        )}
      </div>
      {tab === 'accounts' ? (
        <AccountsTab initial={accountId} keys={keys ?? []} />
      ) : (
        <SshTab keys={keys} reload={reloadKeys} />
      )}
    </div>
  );
}

/** Relit le profil d'un compte et dit ce qui a changé. */
async function refreshAccount(a: Account) {
  const check = await attempt(translate('dialogs.accounts.checkFailed'), () =>
    useAccounts.getState().refreshInfo(a.id),
  );
  if (!check) return;
  if (!check.ok) {
    notify.error(translate('dialogs.accounts.checkFailed'), check.error ?? undefined);
    return;
  }
  notify.success(
    translate('dialogs.accounts.refreshed', { name: a.label || a.username }),
    check.name ?? check.username ?? undefined,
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

/** Page où créer un jeton, selon l'hébergeur (jeton à granularité fine chez GitHub). */
function tokenUrl(input: AccountInput): string | null {
  if (input.provider === 'github' && (!input.host || input.host === 'github.com')) {
    return 'https://github.com/settings/tokens?type=beta';
  }
  return tokenSettingsUrl(input.provider, input.host, input.organization);
}

function AccountsTab({ initial, keys }: { initial?: string; keys: SshKey[] }) {
  const t = useT();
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

  const askDelete = (a: Account) =>
    confirm({
      title: t('dialogs.accounts.deleteTitle', { name: a.label || a.username }),
      message: t('dialogs.accounts.deleteMessage'),
      confirm: t('common.delete'),
      danger: true,
      onConfirm: async () => {
        await attempt(t('dialogs.accounts.deleteFailed'), () => remove(a.id));
        setSelectedId(null);
      },
    });

  // Menu contextuel d'un compte : vérifier, copier, ouvrir le profil, supprimer.
  const accountMenu = (e: React.MouseEvent, a: Account) =>
    openMenu(e, [
      `#${a.label || a.username}`,
      {
        label: t('dialogs.accounts.refresh'),
        icon: <RefreshCw size={15} />,
        onClick: () => void refreshAccount(a),
      },
      {
        label: t('dialogs.accounts.verify'),
        icon: <ShieldCheck size={15} />,
        onClick: async () => {
          const check = await attempt(t('dialogs.accounts.checkFailed'), () =>
            backend.checkAccount(a.id),
          );
          if (!check) return;
          if (check.ok)
            notify.success(t('dialogs.accounts.verify'), check.name ?? check.username ?? '');
          else notify.error(t('dialogs.accounts.checkFailed'), check.error ?? undefined);
        },
      },
      {
        label: t('dialogs.menus.openWeb'),
        icon: <ExternalLink size={15} />,
        onClick: () => void openLink(profileUrl(a)),
      },
      {
        label: t('dialogs.menus.copyUser'),
        icon: <Copy size={15} />,
        onClick: () => {
          void navigator.clipboard.writeText(a.username);
          notify.flash(t('dialogs.menus.copied'));
        },
      },
      {
        label: t('dialogs.accounts.default', { host: a.host }),
        icon: a.isDefault ? <Check size={15} /> : <Star size={15} />,
        onClick: () =>
          void attempt(t('dialogs.accounts.saveFailed'), () =>
            useAccounts.getState().setDefault(a.id, !a.isDefault),
          ),
      },
      '-',
      {
        label: t('common.delete'),
        icon: <Trash2 size={15} />,
        danger: true,
        onClick: () => askDelete(a),
      },
    ]);

  return (
    <div className="accounts-layout">
      <aside className="accounts-list">
        {accounts.map((a) => (
          <button
            key={a.id}
            type="button"
            className={`account-row${selected?.id === a.id ? ' selected' : ''}`}
            onContextMenu={(e) => accountMenu(e, a)}
            onClick={() => {
              setCreating(false);
              setSelectedId(a.id);
            }}
          >
            <AccountAvatar account={a} size={30} />
            <span className="account-row-text">
              <span className="account-row-label">
                {a.label || a.username}
                {a.isDefault && (
                  <Star
                    size={12}
                    className="account-default"
                    aria-label={t('dialogs.accounts.default', { host: a.host })}
                  >
                    <title>{t('dialogs.accounts.default', { host: a.host })}</title>
                  </Star>
                )}
                {a.hasToken && (
                  <span className="badge ok" title={t('dialogs.accounts.tokenBadgeTitle')}>
                    <KeyRound size={10} /> {t('dialogs.accounts.tokenBadge')}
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
          <span className="account-row-label">{t('dialogs.accounts.add')}</span>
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
              onDelete={askDelete}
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
  const t = useT();
  const globalIdentity = useIdentity((s) => s.global);
  const [input, setInput] = useState<AccountInput>(account ? toInput(account) : blankInput());
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState<AccountCheck | 'checking' | null>(null);
  // Options avancées (serveur auto-hébergé, adresse, clé SSH) : ouvertes si déjà utilisées.
  const [advanced, setAdvanced] = useState(
    () =>
      !!account &&
      (account.host !== PROVIDERS[account.provider].host ||
        !!account.email ||
        !!account.sshKeyPath),
  );

  useEffect(() => {
    if (!globalIdentity) void useIdentity.getState().loadGlobal();
  }, [globalIdentity]);

  const set = (patch: Partial<AccountInput>) => setInput((i) => ({ ...i, ...patch }));
  const link = tokenUrl(input);
  const selfHosted = input.provider === 'generic';
  const valid =
    !!input.host.trim() &&
    !!input.username.trim() &&
    (input.provider !== 'azure' || !!input.organization?.trim());
  // L'utilisateur vient de la vérification ; on peut aussi le saisir.
  const canVerify =
    input.provider !== 'generic' &&
    input.provider !== 'bitbucket' &&
    (!!token.trim() || !!account?.hasToken) &&
    (input.provider !== 'azure' || !!input.organization?.trim());

  const payload = (removeToken = false): AccountInput => ({
    ...input,
    label: input.label.trim() || input.username.trim(),
    host: input.host.trim() || PROVIDERS[input.provider].host,
    username: input.username.trim(),
    // Sans adresse propre au compte : celle de l'auteur global.
    email: input.email?.trim() || null,
    organization: input.organization?.trim() || null,
    ...(removeToken ? { token: '' } : token ? { token } : {}),
  });

  const submit = async (removeToken = false) => {
    setSaving(true);
    try {
      const saved = await save(payload(removeToken));
      setToken('');
      notify.success(t(account ? 'dialogs.accounts.saved' : 'dialogs.accounts.added'), saved.label);
      onSaved(saved);
    } catch (e) {
      notify.error(t('dialogs.accounts.saveFailed'), e);
    } finally {
      setSaving(false);
    }
  };

  // Vérifie le jeton (même avant l'enregistrement) et complète l'utilisateur.
  const verify = async () => {
    setCheck('checking');
    try {
      const result = await backend.checkAccountInput({ ...payload(), token: token || undefined });
      setCheck(result);
      if (result.ok) {
        setInput((i) => ({ ...i, username: i.username.trim() || result.username || '' }));
      }
    } catch (e) {
      setCheck({
        ok: false,
        username: null,
        name: null,
        avatarUrl: null,
        email: null,
        error: isEngineError(e) ? e : { code: 'unknown', detail: errorText(e) },
      });
    }
  };

  const changeProvider = (provider: ProviderKind) => {
    setCheck(null);
    set({
      provider,
      host:
        !input.host || input.host === PROVIDERS[input.provider].host
          ? PROVIDERS[provider].host
          : input.host,
    });
  };

  return (
    <div className="account-form">
      <div className="form-grid">
        <Field label={t('dialogs.accounts.provider')}>
          <ProviderSelect value={input.provider} onChange={changeProvider} />
        </Field>
        {input.provider === 'azure' ? (
          <Field
            label={t('dialogs.accounts.organization')}
            help={t('dialogs.accounts.organizationHelp')}
          >
            <input
              className="input mono"
              value={input.organization ?? ''}
              onChange={(e) => set({ organization: e.target.value })}
              placeholder="contoso"
              spellCheck={false}
            />
          </Field>
        ) : selfHosted ? (
          <Field label={t('dialogs.accounts.server')} help={t('dialogs.accounts.serverHelp')}>
            <input
              className="input mono"
              value={input.host}
              onChange={(e) => set({ host: e.target.value })}
              placeholder={t('dialogs.accounts.hostPlaceholder')}
              spellCheck={false}
            />
          </Field>
        ) : (
          <span />
        )}
      </div>

      <Field
        label={t('dialogs.accounts.token')}
        help={
          <>
            {tokenHelp(input.provider)}{' '}
            {link && (
              <button type="button" className="link-btn" onClick={() => void openLink(link)}>
                {t('dialogs.accounts.createToken')} <ExternalLink size={11} />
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
            onChange={(e) => {
              setToken(e.target.value);
              setCheck(null);
            }}
            onKeyDown={(e) => e.key === 'Enter' && canVerify && void verify()}
            placeholder={t(
              account?.hasToken
                ? 'dialogs.accounts.tokenSaved'
                : 'dialogs.accounts.tokenPlaceholder',
            )}
            autoComplete="off"
            spellCheck={false}
            autoFocus={!account}
          />
          {input.provider !== 'generic' && input.provider !== 'bitbucket' && (
            <button
              type="button"
              className="btn"
              onClick={() => void verify()}
              disabled={!canVerify || check === 'checking'}
              title={t('dialogs.accounts.verifyHint')}
            >
              {check === 'checking' ? <Spinner size={13} /> : <ShieldCheck size={15} />}
              {t('dialogs.accounts.verify')}
            </button>
          )}
          {account?.hasToken && (
            <button
              type="button"
              className="icon-btn"
              disabled={saving}
              onClick={() =>
                confirm({
                  title: t('dialogs.accounts.removeTokenConfirmTitle', {
                    name: account.label || account.username,
                  }),
                  message: t('dialogs.accounts.removeTokenConfirmMessage'),
                  confirm: t('common.remove'),
                  danger: true,
                  onConfirm: () => submit(true),
                })
              }
              title={t('dialogs.accounts.removeTokenTitle')}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </Field>

      <AnimatePresence>
        {check && check !== 'checking' && (
          <motion.div
            className={`check-result${!check.ok ? ' error' : ''}`}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            {check.ok ? (
              <>
                <Avatar
                  name={check.name ?? check.username ?? '?'}
                  url={check.avatarUrl}
                  size={24}
                />
                <span>
                  {t('dialogs.accounts.connectedAs')}{' '}
                  <strong>{check.name ?? check.username}</strong>
                  {check.name && check.username && (
                    <span className="faint"> ({check.username})</span>
                  )}
                </span>
                <Check size={16} className="ok-icon" />
              </>
            ) : (
              <>
                <CircleAlert size={16} />
                <span>
                  {check.error ? errorText(check.error) : t('dialogs.accounts.checkFailed')}
                </span>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="form-grid">
        <Field label={t('dialogs.accounts.username')} help={t('dialogs.accounts.usernameHelp')}>
          <input
            className="input"
            value={input.username}
            onChange={(e) => set({ username: e.target.value })}
            spellCheck={false}
          />
        </Field>
        <Field label={t('dialogs.accounts.label')} help={t('dialogs.accounts.labelHelp')}>
          <input
            className="input"
            value={input.label}
            onChange={(e) => set({ label: e.target.value })}
            placeholder={input.username || t('dialogs.accounts.labelPlaceholder')}
          />
        </Field>
      </div>

      {account && (
        <Setting
          title={t('dialogs.accounts.default', { host: account.host })}
          desc={t('dialogs.accounts.defaultDesc')}
        >
          <Switch
            label={t('dialogs.accounts.default', { host: account.host })}
            on={account.isDefault}
            onChange={(on) =>
              void attempt(t('dialogs.accounts.saveFailed'), () =>
                useAccounts.getState().setDefault(account.id, on),
              )
            }
          />
        </Setting>
      )}

      <button
        type="button"
        className={`advanced-toggle${advanced ? ' open' : ''}`}
        aria-expanded={advanced}
        onClick={() => setAdvanced(!advanced)}
      >
        <ChevronRight size={14} />
        {t('dialogs.accounts.advanced')}
      </button>
      <AnimatePresence initial={false}>
        {advanced && (
          <motion.div
            className="advanced-body"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
          >
            <div className="form-grid">
              {!selfHosted && (
                <Field
                  label={t('dialogs.accounts.server')}
                  help={t('dialogs.accounts.selfHostedHelp', {
                    provider: providerName(input.provider),
                  })}
                >
                  <input
                    className="input mono"
                    value={input.host === PROVIDERS[input.provider].host ? '' : input.host}
                    onChange={(e) =>
                      set({
                        host: e.target.value.trim()
                          ? e.target.value
                          : PROVIDERS[input.provider].host,
                      })
                    }
                    placeholder={PROVIDERS[input.provider].host}
                    spellCheck={false}
                  />
                </Field>
              )}
              <Field
                label={t('dialogs.accounts.email')}
                help={
                  globalIdentity?.email
                    ? t('dialogs.accounts.emailGlobal', { email: globalIdentity.email })
                    : t('dialogs.accounts.emailHelp')
                }
              >
                <input
                  className="input"
                  type="email"
                  value={input.email ?? ''}
                  onChange={(e) => set({ email: e.target.value })}
                  placeholder={globalIdentity?.email ?? ''}
                  spellCheck={false}
                />
              </Field>
              <Field label={t('dialogs.accounts.sshKey')} help={t('dialogs.accounts.sshKeyHelp')}>
                <select
                  className="select"
                  value={input.sshKeyPath ?? ''}
                  onChange={(e) => set({ sshKeyPath: e.target.value || null })}
                >
                  <option value="">{t('dialogs.accounts.sshKeyAuto')}</option>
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
          </motion.div>
        )}
      </AnimatePresence>

      <div className="form-actions">
        {account && (
          <button type="button" className="btn ghost danger-text" onClick={() => onDelete(account)}>
            <Trash2 size={14} />
            {t('dialogs.accounts.delete')}
          </button>
        )}
        <span className="grow" />
        <button
          type="button"
          className="btn primary"
          disabled={!valid || saving}
          onClick={() => void submit()}
        >
          {saving ? <Spinner size={13} /> : <Check size={15} />}
          {t(account ? 'dialogs.accounts.save' : 'dialogs.accounts.create')}
        </button>
      </div>
    </div>
  );
}

/** Choix de l'hébergeur : liste déroulante avec les logos. */
function ProviderSelect({
  value,
  onChange,
}: {
  value: ProviderKind;
  onChange: (provider: ProviderKind) => void;
}) {
  return (
    <button
      type="button"
      className="select provider-select"
      onClick={(e) =>
        openMenuBelow(
          e.currentTarget,
          (Object.keys(PROVIDERS) as ProviderKind[]).map((p) => ({
            label: providerName(p),
            icon: <ProviderMark provider={p} size={16} />,
            onClick: () => onChange(p),
          })),
        )
      }
    >
      <ProviderMark provider={value} size={18} />
      <span className="grow">{providerName(value)}</span>
      <ChevronDown size={14} className="provider-select-chevron" aria-hidden />
    </button>
  );
}

/* ── Clés SSH ────────────────────────────────────────────────────────────── */

function SshTab({ keys, reload }: { keys: SshKey[] | null; reload: () => Promise<void> }) {
  const t = useT();
  const accounts = useAccounts((s) => s.accounts);
  const githubAccounts = accounts.filter((a) => a.provider === 'github');
  const [copied, setCopied] = useState<string | null>(null);

  const copy = async (key: SshKey) => {
    try {
      await navigator.clipboard.writeText(key.publicKey);
      setCopied(key.path);
      setTimeout(() => setCopied((c) => (c === key.path ? null : c)), 1600);
    } catch (e) {
      notify.error(t('dialogs.ssh.copyFailed'), e);
    }
  };

  const upload = (key: SshKey, account: Account) =>
    attempt(t('dialogs.ssh.uploadFailed'), async () => {
      const title = `Gitsune — ${key.comment || key.path.split(/[\\/]/).pop()}`;
      await backend.uploadSshKey(account.id, key.path, title);
      notify.success(t('dialogs.ssh.uploaded'), `${account.label} (${account.username})`);
    });

  return (
    <div className="ssh-layout">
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
                {t(copied === k.path ? 'dialogs.ssh.copied' : 'dialogs.ssh.copy')}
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
                  {t('dialogs.ssh.toGithub')}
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
  const t = useT();
  const accounts = useAccounts((s) => s.accounts);
  const [name, setName] = useState('id_ed25519_gitsune');
  const [comment, setComment] = useState(accounts.find((a) => a.email)?.email ?? '');
  const [passphrase, setPassphrase] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const mismatch = !!again && passphrase !== again;
  const nameError = /[\\/\s]/.test(name) ? t('dialogs.ssh.fileNameError') : null;

  return (
    <form
      className="ssh-new"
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
          await onCreated();
        }
      }}
    >
      <h3>{t('dialogs.ssh.newTitle')}</h3>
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
      <button
        type="submit"
        className="btn primary"
        disabled={busy || mismatch || !!nameError || !name}
      >
        {busy ? <Spinner size={13} /> : <KeyRound size={15} />}
        {t('dialogs.ssh.create')}
      </button>
    </form>
  );
}

/** Page web du compte chez l'hébergeur. */
function profileUrl(a: Account) {
  const host = a.host || PROVIDERS[a.provider].host;
  if (a.provider === 'azure') return `https://${host}/${a.organization ?? ''}`;
  return `https://${host}/${a.username}`;
}
