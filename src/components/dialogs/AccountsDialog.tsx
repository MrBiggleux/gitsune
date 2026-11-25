import { AnimatePresence, motion } from 'motion/react';
import {
  Building2,
  Check,
  CircleAlert,
  Copy,
  ExternalLink,
  KeyRound,
  LogIn,
  MonitorCheck,
  Plus,
  ChevronRight,
  ShieldCheck,
  Star,
  Trash2,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { t as translate, useT } from '../../i18n';
import { isEngineError } from '../../i18n/errors';
import { backend } from '../../lib/backend';
import { openLink } from '../../lib/openLink';
import type {
  Account,
  AccountAuth,
  AccountCheck,
  AccountInput,
  DeviceCode,
  ProviderKind,
  SshKey,
} from '../../lib/types';
import {
  accountInput,
  PROVIDERS,
  providerName,
  tokenHelp,
  tokenSettingsUrl,
  useAccounts,
} from '../../store/accounts';
import { useIdentity } from '../../store/identity';
import { attempt, errorText, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { openMenu } from '../Menu';
import { Select } from '../Select';
import { Avatar, Field, Segmented, Setting, Spinner, Switch } from '../ui';
import { AccountAvatar, ProviderMark } from './common';
import { SshKeysSettings } from './SshKeysSettings';

export type AccountsTab = 'accounts' | 'ssh';
type Tab = AccountsTab;

/**
 * Comptes et clés SSH : section « Comptes » des Réglages (les commandes « Comptes » ouvrent
 * les Réglages sur cette section).
 */
export function AccountsSettings({
  accountId,
  view: tab,
}: {
  accountId?: string;
  /** Section affichée : comptes, ou clés SSH (deux sections voisines des Réglages). */
  view: Tab;
}) {
  const t = useT();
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
    // Jetons valides mais sans certaines portées : signalés une fois, compte par compte.
    const incomplete: string[] = [];
    for (const a of accounts) {
      const check = await refreshInfo(a.id).catch(() => null);
      if (!check?.ok) failed++;
      else if (check.missingScopes.length)
        incomplete.push(`${a.label || a.username} : ${check.missingScopes.join(', ')}`);
    }
    setRefreshing(false);
    if (failed) notify.error(t('dialogs.accounts.refreshSomeFailed', { count: failed }));
    else notify.success(t('dialogs.accounts.refreshedAll'));
    if (incomplete.length)
      notify.info(
        t('dialogs.accounts.missingScopes', { scopes: incomplete.join(' · ') }),
        t('dialogs.accounts.missingScopesHint'),
      );
  };

  return (
    <div className="accounts-settings">
      <div className="accounts-top">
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
        <SshKeysSettings keys={keys} reload={reloadKeys} />
      )}
    </div>
  );
}

/** Jeton valide mais incomplet : portées manquantes signalées (sans bloquer). */
function warnMissingScopes(check: AccountCheck) {
  if (!check.ok || !check.missingScopes.length) return;
  notify.info(
    translate('dialogs.accounts.missingScopes', { scopes: check.missingScopes.join(', ') }),
    translate('dialogs.accounts.missingScopesHint'),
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
  warnMissingScopes(check);
}

/* ── Comptes ─────────────────────────────────────────────────────────────── */

const blankInput = (provider: ProviderKind = 'github'): AccountInput => ({
  provider,
  label: '',
  host: PROVIDERS[provider].host,
  username: '',
  email: null,
  organization: null,
  repoFilter: null,
  sshKeyPath: null,
});

/**
 * Portées pré-cochées du jeton classique GitHub : dépôts, workflows (pousser un fichier de
 * `.github/workflows`), organisations, projets des issues en lecture, clés SSH (ajout
 * depuis Réglages › Clés SSH) et alertes de sécurité (vue Sécurité). Les mêmes que `SCOPES` du moteur (providers/github.rs), qui
 * signale celles qui manquent à la vérification du jeton.
 */
const GITHUB_SCOPES = 'repo,workflow,read:org,read:project,write:public_key,security_events';

/** Hôte GitHub du compte (github.com ou GitHub Enterprise Server). */
const githubHost = (input: AccountInput) =>
  input.host.trim() && input.host.trim() !== 'github.com' ? input.host.trim() : 'github.com';

/**
 * Page où créer un jeton, selon l'hébergeur. GitHub : jeton classique avec les portées
 * utiles déjà cochées (la page de GitHub les prend dans l'adresse).
 */
function tokenUrl(input: AccountInput): string | null {
  if (input.provider === 'github') {
    return `https://${githubHost(input)}/settings/tokens/new?scopes=${GITHUB_SCOPES}&description=Gitsune`;
  }
  return tokenSettingsUrl(input.provider, input.host, input.organization);
}

/** Résultat de vérification pour une erreur (moteur ou JavaScript). */
const failedCheck = (e: unknown): AccountCheck => ({
  ok: false,
  username: null,
  name: null,
  avatarUrl: null,
  email: null,
  error: isEngineError(e) ? e : { code: 'unknown', detail: errorText(e) },
  missingScopes: [],
});

/** GitHub : création d'un jeton à granularité fine (droits à choisir à la main). */
function fineTokenUrl(input: AccountInput): string | null {
  return input.provider === 'github'
    ? `https://${githubHost(input)}/settings/personal-access-tokens/new`
    : null;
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
          warnMissingScopes(check);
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
                  <span
                    className="badge ok"
                    title={t(
                      a.auth === 'entra'
                        ? 'dialogs.accounts.entraBadgeTitle'
                        : a.auth === 'windows'
                          ? 'dialogs.accounts.windowsBadgeTitle'
                          : 'dialogs.accounts.tokenBadgeTitle',
                    )}
                  >
                    {a.auth === 'entra' ? (
                      <LogIn size={10} />
                    ) : a.auth === 'windows' ? (
                      <MonitorCheck size={10} />
                    ) : (
                      <KeyRound size={10} />
                    )}{' '}
                    {t(
                      a.auth === 'entra'
                        ? 'dialogs.accounts.auth.entraShort'
                        : a.auth === 'windows'
                          ? 'dialogs.accounts.auth.windowsShort'
                          : 'dialogs.accounts.tokenBadge',
                    )}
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
  const [input, setInput] = useState<AccountInput>(account ? accountInput(account) : blankInput());
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState<AccountCheck | 'checking' | null>(null);
  // Connexion Microsoft : code affiché, puis connexion terminée (à enregistrer).
  const [flow, setFlow] = useState<{ code: DeviceCode; done: boolean } | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  // Connexion abandonnée (dialogue fermé sans enregistrer) : oubliée par le moteur.
  const pendingFlow = useRef<string | null>(null);
  // Connexion par code GitHub (OAuth device flow, kit du Bestiaire) : même déroulé, le jeton
  // OAuth reste dans le moteur jusqu'à l'enregistrement du compte.
  const [ghFlow, setGhFlow] = useState<{ code: DeviceCode; done: boolean } | null>(null);
  const pendingGhFlow = useRef<string | null>(null);
  const [deviceAvailable, setDeviceAvailable] = useState(false);
  useEffect(() => {
    void backend
      .githubDeviceAvailable()
      .then(setDeviceAvailable)
      .catch(() => setDeviceAvailable(false));
    return () => {
      if (pendingFlow.current) void backend.entraCancel(pendingFlow.current);
      if (pendingGhFlow.current) void backend.githubDeviceCancel(pendingGhFlow.current);
    };
  }, []);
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
  const fineLink = fineTokenUrl(input);
  // Page des jetons existants : ajouter une portée manquante au jeton déjà créé.
  const editTokenLink = tokenSettingsUrl(input.provider, input.host, input.organization);
  const selfHosted = input.provider === 'generic';
  // Azure DevOps : jeton, connexion Microsoft (dev.azure.com) ou compte Windows (serveur).
  const auth: AccountAuth = input.provider === 'azure' ? (input.auth ?? 'token') : 'token';
  const onServer = input.host.trim() !== '' && input.host.trim() !== PROVIDERS.azure.host;
  const signedIn = !!flow?.done || (account?.auth === 'entra' && account.hasToken);
  // github.com seulement : un GitHub Enterprise Server aurait sa propre application OAuth.
  const deviceFlow =
    deviceAvailable &&
    input.provider === 'github' &&
    (input.host.trim() || PROVIDERS.github.host) === PROVIDERS.github.host;
  const ghSignedIn = !!ghFlow?.done;
  const valid =
    !!input.host.trim() &&
    !!input.username.trim() &&
    (input.provider !== 'azure' || !!input.organization?.trim()) &&
    (auth !== 'entra' || signedIn) &&
    (auth !== 'windows' || onServer);
  // L'utilisateur vient de la vérification ; on peut aussi le saisir. Bitbucket l'exige
  // (ou l'adresse du compte, pour un jeton d'API) : il sert à s'identifier.
  const canVerify =
    input.provider !== 'generic' &&
    (auth === 'windows'
      ? onServer
      : auth === 'entra'
        ? signedIn
        : !!token.trim() || !!account?.hasToken || ghSignedIn) &&
    (input.provider !== 'azure' || !!input.organization?.trim()) &&
    (input.provider !== 'bitbucket' || !!input.username.trim() || !!input.email?.trim());

  const payload = (removeToken = false): AccountInput => ({
    ...input,
    label: input.label.trim() || input.username.trim(),
    host: input.host.trim() || PROVIDERS[input.provider].host,
    username: input.username.trim(),
    // Sans adresse propre au compte : celle de l'auteur global.
    email: input.email?.trim() || null,
    organization: input.organization?.trim() || null,
    repoFilter: input.repoFilter?.trim() || null,
    auth,
    entraFlow: auth === 'entra' && flow?.done ? flow.code.flowId : null,
    deviceFlow: auth === 'token' && ghFlow?.done ? ghFlow.code.flowId : null,
    ...(auth !== 'token' ? {} : removeToken ? { token: '' } : token ? { token } : {}),
  });

  const submit = async (removeToken = false) => {
    setSaving(true);
    try {
      const saved = await save(payload(removeToken));
      setToken('');
      // Connexion Microsoft ou GitHub enregistrée : plus rien à annuler.
      pendingFlow.current = null;
      setFlow(null);
      pendingGhFlow.current = null;
      setGhFlow(null);
      notify.success(t(account ? 'dialogs.accounts.saved' : 'dialogs.accounts.added'), saved.label);
      onSaved(saved);
    } catch (e) {
      notify.error(t('dialogs.accounts.saveFailed'), e);
    } finally {
      setSaving(false);
    }
  };

  // Vérification réussie : complète l'utilisateur et propose l'adresse du compte.
  const fillFrom = (result: AccountCheck) => {
    // Adresse publique du compte : proposée (options avancées ouvertes pour la montrer)
    // si aucune n'est saisie et qu'elle diffère de celle de l'auteur global.
    const email = result.email?.trim();
    const fill = !input.email?.trim() && !!email && email !== globalIdentity?.email;
    setInput((i) => ({
      ...i,
      username: i.username.trim() || result.username || '',
      ...(fill ? { email } : {}),
    }));
    if (fill) setAdvanced(true);
  };

  // Connexion Microsoft : code copié et page de connexion ouverte ; le moteur attend la
  // saisie du code, puis vérifie le compte dans l'organisation.
  const signIn = async () => {
    const organization = input.organization?.trim() ?? '';
    setCheck(null);
    setSigningIn(true);
    try {
      if (pendingFlow.current) void backend.entraCancel(pendingFlow.current);
      const code = await backend.entraStart(organization);
      pendingFlow.current = code.flowId;
      setFlow({ code, done: false });
      void navigator.clipboard.writeText(code.userCode).catch(() => undefined);
      void openLink(code.verificationUri);
      const result = await backend.entraWait(code.flowId, organization);
      setFlow({ code, done: true });
      setCheck(result);
      if (result.ok) fillFrom(result);
    } catch (e) {
      pendingFlow.current = null;
      setFlow(null);
      setCheck(failedCheck(e));
    } finally {
      setSigningIn(false);
    }
  };

  // Connexion par code GitHub : code copié et page github.com/login/device ouverte ; le
  // moteur attend la saisie du code, puis vérifie le compte et ses portées.
  const gitHubSignIn = async () => {
    setCheck(null);
    setSigningIn(true);
    try {
      if (pendingGhFlow.current) void backend.githubDeviceCancel(pendingGhFlow.current);
      const code = await backend.githubDeviceStart(input.host.trim() || PROVIDERS.github.host);
      pendingGhFlow.current = code.flowId;
      setGhFlow({ code, done: false });
      setToken('');
      void navigator.clipboard.writeText(code.userCode).catch(() => undefined);
      void openLink(code.verificationUri);
      const result = await backend.githubDeviceWait(code.flowId);
      setGhFlow({ code, done: true });
      setCheck(result);
      if (result.ok) fillFrom(result);
    } catch (e) {
      pendingGhFlow.current = null;
      setGhFlow(null);
      // Connexion abandonnée (« Annuler ») : rien à signaler.
      if (!(isEngineError(e) && e.code === 'superseded')) setCheck(failedCheck(e));
    } finally {
      setSigningIn(false);
    }
  };

  const cancelGitHubSignIn = () => {
    if (pendingGhFlow.current) void backend.githubDeviceCancel(pendingGhFlow.current);
    pendingGhFlow.current = null;
    setGhFlow(null);
  };

  const cancelSignIn = () => {
    if (pendingFlow.current) void backend.entraCancel(pendingFlow.current);
    pendingFlow.current = null;
    setFlow(null);
  };

  const changeAuth = (mode: AccountAuth) => {
    cancelSignIn();
    setCheck(null);
    set({
      auth: mode,
      // Entra : dev.azure.com seulement ; Windows : un serveur à indiquer.
      host:
        mode === 'entra' ? PROVIDERS.azure.host : mode === 'windows' && !onServer ? '' : input.host,
    });
    if (mode === 'windows') setAdvanced(false);
  };

  // Vérifie le jeton (même avant l'enregistrement) et complète l'utilisateur.
  const verify = async () => {
    setCheck('checking');
    try {
      const result = await backend.checkAccountInput({ ...payload(), token: token || undefined });
      setCheck(result);
      if (result.ok) fillFrom(result);
    } catch (e) {
      setCheck(failedCheck(e));
    }
  };

  const changeProvider = (provider: ProviderKind) => {
    setCheck(null);
    cancelSignIn();
    cancelGitHubSignIn();
    set({
      auth: 'token',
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
            label={t(onServer ? 'dialogs.accounts.collection' : 'dialogs.accounts.organization')}
            help={t(
              onServer ? 'dialogs.accounts.collectionHelp' : 'dialogs.accounts.organizationHelp',
            )}
          >
            <input
              className="input mono"
              value={input.organization ?? ''}
              onChange={(e) => {
                set({ organization: e.target.value });
                if (auth === 'entra') cancelSignIn();
              }}
              placeholder={onServer ? 'tfs/DefaultCollection' : 'contoso'}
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

      {input.provider === 'azure' && (
        <Field
          label={t('dialogs.accounts.auth.label')}
          help={t(`dialogs.accounts.auth.${auth}Help`)}
        >
          <Segmented<AccountAuth>
            value={auth}
            onChange={changeAuth}
            options={[
              { value: 'token', label: t('dialogs.accounts.auth.token') },
              { value: 'entra', label: t('dialogs.accounts.auth.entra') },
              { value: 'windows', label: t('dialogs.accounts.auth.windows') },
            ]}
          />
        </Field>
      )}

      {auth === 'windows' && (
        <Field label={t('dialogs.accounts.server')} help={t('dialogs.accounts.auth.serverHelp')}>
          <div className="input-row">
            <input
              className="input mono"
              value={onServer ? input.host : ''}
              onChange={(e) => {
                set({ host: e.target.value });
                setCheck(null);
              }}
              placeholder="devops.contoso.local"
              spellCheck={false}
            />
            <button
              type="button"
              className="btn"
              onClick={() => void verify()}
              disabled={!canVerify || check === 'checking'}
              title={t('dialogs.accounts.verifyHint')}
            >
              {check === 'checking' ? <Spinner size={13} /> : <MonitorCheck size={15} />}
              {t('dialogs.accounts.verify')}
            </button>
          </div>
        </Field>
      )}

      {auth === 'entra' && (
        <Field label={t('dialogs.accounts.entra.title')} help={t('dialogs.accounts.entra.help')}>
          {flow && !flow.done ? (
            <motion.div
              className="entra-code"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <span className="faint">{t('dialogs.accounts.entra.enterCode')}</span>
              <code className="entra-code-value">{flow.code.userCode}</code>
              <button
                type="button"
                className="icon-btn"
                title={t('common.copy')}
                onClick={() => {
                  void navigator.clipboard.writeText(flow.code.userCode);
                  notify.flash(t('repo.menus.copied'));
                }}
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() => void openLink(flow.code.verificationUri)}
              >
                {t('dialogs.accounts.entra.openPage')} <ExternalLink size={12} />
              </button>
              <span className="grow" />
              <span className="entra-waiting faint">
                <Spinner size={12} /> {t('dialogs.accounts.entra.waiting')}
              </span>
              <button type="button" className="btn small ghost" onClick={cancelSignIn}>
                {t('common.cancel')}
              </button>
            </motion.div>
          ) : (
            <div className="input-row">
              <button
                type="button"
                className="btn primary"
                disabled={!input.organization?.trim() || signingIn}
                onClick={() => void signIn()}
              >
                {signingIn ? <Spinner size={13} /> : <LogIn size={15} />}
                {t(signedIn ? 'dialogs.accounts.entra.again' : 'dialogs.accounts.entra.signIn')}
              </button>
              <span className={`entra-state${signedIn ? ' ok' : ''}`}>
                {signedIn ? <Check size={14} /> : <Building2 size={14} />}
                {t(
                  signedIn
                    ? 'dialogs.accounts.entra.signedIn'
                    : 'dialogs.accounts.entra.notSignedIn',
                )}
              </span>
              {account?.auth === 'entra' && account.hasToken && !flow && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => void verify()}
                  disabled={check === 'checking'}
                  title={t('dialogs.accounts.verifyHint')}
                >
                  {check === 'checking' ? <Spinner size={13} /> : <ShieldCheck size={15} />}
                  {t('dialogs.accounts.verify')}
                </button>
              )}
            </div>
          )}
        </Field>
      )}

      {deviceFlow && (
        <Field label={t('dialogs.accounts.github.title')} help={t('dialogs.accounts.github.help')}>
          {ghFlow && !ghFlow.done ? (
            <motion.div
              className="entra-code"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <span className="faint">{t('dialogs.accounts.entra.enterCode')}</span>
              <code className="entra-code-value">{ghFlow.code.userCode}</code>
              <button
                type="button"
                className="icon-btn"
                title={t('common.copy')}
                aria-label={t('common.copy')}
                onClick={() => {
                  void navigator.clipboard.writeText(ghFlow.code.userCode);
                  notify.flash(t('repo.menus.copied'));
                }}
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                className="btn small"
                onClick={() => void openLink(ghFlow.code.verificationUri)}
              >
                {t('dialogs.accounts.entra.openPage')} <ExternalLink size={12} />
              </button>
              <span className="grow" />
              <span className="entra-waiting faint">
                <Spinner size={12} /> {t('dialogs.accounts.entra.waiting')}
              </span>
              <button type="button" className="btn small ghost" onClick={cancelGitHubSignIn}>
                {t('common.cancel')}
              </button>
            </motion.div>
          ) : (
            <div className="input-row">
              <button
                type="button"
                className="btn"
                disabled={signingIn}
                onClick={() => void gitHubSignIn()}
              >
                {signingIn ? <Spinner size={13} /> : <LogIn size={15} />}
                {t(ghSignedIn ? 'dialogs.accounts.entra.again' : 'dialogs.accounts.github.signIn')}
              </button>
              {ghSignedIn && (
                <span className="entra-state ok">
                  <Check size={14} /> {t('dialogs.accounts.github.signedIn')}
                </span>
              )}
            </div>
          )}
        </Field>
      )}

      {auth === 'token' && (
        <Field
          label={t('dialogs.accounts.token')}
          help={
            <>
              {tokenHelp(input.provider)}{' '}
              {link && (
                <button
                  type="button"
                  className="link-btn"
                  title={fineLink ? t('dialogs.accounts.createTokenScoped') : undefined}
                  onClick={() => void openLink(link)}
                >
                  {t('dialogs.accounts.createToken')} <ExternalLink size={11} />
                </button>
              )}
              {fineLink && (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => void openLink(fineLink)}
                  >
                    {t('dialogs.accounts.createFineToken')} <ExternalLink size={11} />
                  </button>
                </>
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
            {input.provider !== 'generic' && (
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
      )}

      <AnimatePresence>
        {check && check !== 'checking' && (
          <motion.div
            key="result"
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
        {/* Jeton valide mais incomplet (jeton classique GitHub) : portées à ajouter. */}
        {check && check !== 'checking' && check.ok && check.missingScopes.length > 0 && (
          <motion.div
            key="scopes"
            className="check-result warn"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
          >
            <TriangleAlert size={16} />
            <span>
              <strong>
                {t('dialogs.accounts.missingScopes', { scopes: check.missingScopes.join(', ') })}
              </strong>{' '}
              {t('dialogs.accounts.missingScopesHint')}{' '}
              {editTokenLink && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => void openLink(editTokenLink)}
                >
                  {t('dialogs.accounts.editToken')} <ExternalLink size={11} />
                </button>
              )}
            </span>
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
      {input.provider !== 'generic' && (
        <Field label={t('dialogs.accounts.repoFilter')} help={t('dialogs.accounts.repoFilterHelp')}>
          <input
            className="input mono"
            value={input.repoFilter ?? ''}
            onChange={(e) => set({ repoFilter: e.target.value })}
            placeholder={t('dialogs.accounts.repoFilterPlaceholder')}
            spellCheck={false}
          />
        </Field>
      )}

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
              {!selfHosted && auth === 'token' && (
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
                <Select
                  value={input.sshKeyPath ?? ''}
                  onChange={(path) => set({ sshKeyPath: path || null })}
                  options={[
                    { value: '', label: t('dialogs.accounts.sshKeyAuto') },
                    ...keys.map((k) => ({
                      value: k.path.replace(/\.pub$/, ''),
                      label: `${k.path
                        .split(/[\\/]/)
                        .pop()
                        ?.replace(/\.pub$/, '')} — ${k.comment || k.kind}`,
                    })),
                  ]}
                />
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
    <Select<ProviderKind>
      value={value}
      onChange={onChange}
      options={(Object.keys(PROVIDERS) as ProviderKind[]).map((p) => ({
        value: p,
        label: providerName(p),
        icon: <ProviderMark provider={p} size={16} />,
      }))}
    />
  );
}

/** Page web du compte chez l'hébergeur. */
function profileUrl(a: Account) {
  const host = a.host || PROVIDERS[a.provider].host;
  if (a.provider === 'azure') return `https://${host}/${a.organization ?? ''}`;
  return `https://${host}/${a.username}`;
}
