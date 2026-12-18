import { AnimatePresence, motion } from 'motion/react';
import {
  ChevronDown,
  CircleAlert,
  CircleCheck,
  ShieldAlert,
  Download,
  FolderGit2,
  FolderOpen,
  FolderTree,
  GitBranch,
  History,
  Link2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  TriangleAlert,
  Webhook,
} from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { t as translate, useT } from '../../i18n';
import { describeError } from '../../i18n/errors';
import { backend } from '../../lib/backend';
import { relativeTime } from '../../lib/format';
import { SKILL_TARGETS, skillDir, targetDir } from '../../lib/skillTargets';
import type {
  AutoAccept,
  DeploymentView,
  GlobalHooksInfo,
  RemoteRepo,
  SkillTarget,
  SourceChannel,
  SourceKind,
  SourceOptions,
  SourceScope,
  SourcesInfo,
  SourceView,
  UpdatePolicy,
} from '../../lib/types';
import { remoteTarget, useAccounts } from '../../store/accounts';
import { useHooks } from '../../store/hooks';
import { repoName } from '../../store/recent';
import { useTabs } from '../../store/tabs';
import { refreshReposSources, repoSourcesActions, useRepoSources } from '../../store/repoSources';
import { useSources } from '../../store/sources';
import { attempt, notify, errorText } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { Segmented, Setting, Spinner, Switch } from '../ui';
import { AccountPicker } from './AccountPicker';
import { Combobox, Select } from '../Select';

const HOURS = ['0', '1', '3', '6', '12', '24'] as const;

/** Onglet des Réglages qui affiche les sources : celles qui fournissent ce type de ressource. */
export type SourceUse = 'hooks' | 'skills';
/** Skills : dossiers de l'utilisateur (tous les dépôts) ou dépôts choisis. */
export type SkillPlace = 'global' | 'repo';

/** La source sert-elle à cet onglet (dépôt commun, ou dépôt dédié à ce type) ? */
const serves = (scope: SourceScope, use: SourceUse) => scope === 'all' || scope === use;

/**
 * Sources partagées d'un onglet des Réglages (Hooks ou Skills) : dépôts Git ou dossiers
 * qui fournissent hooks et skills à l'équipe, un dépôt commun ou un dépôt par type de
 * ressource. Gitsune en garde une copie locale, la vérifie et la met à jour ; hooks et
 * skills sont déployés chez l'utilisateur (`place` « global » : hooks globaux, dossiers de
 * skills) ou dans des dépôts (`place` « repo »).
 * `global` / `onGlobal` : hooks globaux partagés avec l'onglet Hooks (sinon lus ici).
 */
export function SourcesSettings({
  use,
  place,
  global: sharedGlobal,
  onGlobal: sharedOnGlobal,
}: {
  use: SourceUse;
  /**
   * Déploiement montré : chez l'utilisateur (`global`) ou dans les dépôts (`repo`, avec
   * « Utilisée dans »). Absent : tout est montré.
   */
  place?: SkillPlace;
  global?: GlobalHooksInfo | null;
  onGlobal?: (info: GlobalHooksInfo) => void;
}) {
  const t = useT();
  const all = useSources((s) => s.info);
  const checking = useSources((s) => s.checking);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [ownGlobal, setOwnGlobal] = useState<GlobalHooksInfo | null>(null);
  const global = sharedOnGlobal ? (sharedGlobal ?? null) : ownGlobal;
  const setGlobal = sharedOnGlobal ?? setOwnGlobal;

  useEffect(() => {
    void useSources.getState().load();
    // Dépôts qui utilisent les sources (« Utilisée dans »).
    void refreshReposSources();
    if (!sharedOnGlobal) void backend.globalHooksInfo().then(setOwnGlobal, () => undefined);
  }, [sharedOnGlobal]);

  // Sources de cet onglet seulement (astuce React : `useMemo`, la liste filtrée garde son
  // identité tant que les sources ne changent pas).
  const info = useMemo(
    () => all && { ...all, sources: all.sources.filter((s) => serves(s.scope, use)) },
    [all, use],
  );
  // Une seule source : dépliée d'office.
  const shown = open ?? (info?.sources.length === 1 ? info.sources[0].id : null);

  if (!info) {
    return (
      <div className="details-loading">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="sources-section">
      <div className="hooks-list-head">
        <h3>
          <FolderTree size={15} /> {t('sources.title')}
        </h3>
      </div>
      <p className="faint">{t(`sources.intro.${use}`)}</p>
      <div className="sources-toolbar">
        <button type="button" className="btn small primary" onClick={() => setAdding((a) => !a)}>
          <Plus size={14} /> {t('sources.add')}
        </button>
        {info.sources.length > 0 && (
          <button
            type="button"
            className="btn small"
            disabled={checking}
            onClick={() => void useSources.getState().check(null)}
          >
            {checking ? <Spinner size={12} /> : <RefreshCw size={14} />}{' '}
            {checking ? t('sources.checking') : t('sources.checkAll')}
          </button>
        )}
      </div>

      <AnimatePresence initial={false}>
        {adding && (
          <motion.div
            className="sources-add-wrap"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
          >
            <AddSourceForm
              use={use}
              onDone={(id) => {
                setAdding(false);
                if (id) setOpen(id);
              }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {info.sources.length === 0 && !adding ? (
        <div className="sources-empty">
          <FolderTree size={28} />
          <strong>{t('sources.emptyTitle')}</strong>
          <p className="faint">{t(`sources.emptyBody.${use}`)}</p>
          <pre className="sources-tree mono">{t(`sources.emptyTree.${use}`)}</pre>
        </div>
      ) : (
        <div className="sources-list">
          {info.sources.map((source) => (
            <SourceCard
              key={source.id}
              use={use}
              place={place}
              source={source}
              info={info}
              open={shown === source.id}
              onToggle={() => setOpen(shown === source.id ? '' : source.id)}
              global={global}
              onGlobal={setGlobal}
            />
          ))}
        </div>
      )}

      {info.sources.length > 0 && (
        <Setting title={t('sources.checkEvery')} desc={t('sources.checkEveryDesc')}>
          <Select
            value={String(info.checkHours)}
            onChange={(h) => void apply(() => backend.setSourcesCheckHours(Number(h)))}
            options={[
              ...HOURS.map((h) => ({ value: h, label: t(`sources.hours.${h}`) })),
              ...(HOURS.includes(String(info.checkHours) as (typeof HOURS)[number])
                ? []
                : [{ value: String(info.checkHours), label: `${info.checkHours} h` }]),
            ]}
          />
        </Setting>
      )}
    </div>
  );
}

/** Action sur les sources : nouvel état affiché, erreur signalée. */
async function apply(action: () => Promise<SourcesInfo>, title?: string) {
  const info = await attempt(title ?? translate('sources.failed.action'), action);
  if (info) useSources.getState().set(info);
  return info;
}

/* ── Ajout ───────────────────────────────────────────────────────────────── */

function AddSourceForm({ use, onDone }: { use: SourceUse; onDone: (id: string | null) => void }) {
  const t = useT();
  // Dépôt dédié au type de l'onglet par défaut ; « commun » pour un dépôt hooks + skills.
  const [scope, setScope] = useState<SourceScope>(use);
  const [kind, setKind] = useState<SourceKind>('git');
  const [location, setLocation] = useState('');
  const [name, setName] = useState('');
  const [channel, setChannel] = useState<SourceChannel>('stable');
  const [branch, setBranch] = useState('');
  const [accountId, setAccountId] = useState('');
  const [policy, setPolicy] = useState<UpdatePolicy | ''>('');
  const [recursive, setRecursive] = useState(false);
  const [busy, setBusy] = useState(false);
  // Dépôt Git : choisi parmi ceux des comptes (s'il y en a), ou saisi par son URL.
  const hasAccounts = useAccounts((s) => s.accounts.length > 0);
  const [from, setFrom] = useState<'accounts' | 'url'>('accounts');
  const fromAccounts = kind === 'git' && hasAccounts && from === 'accounts';

  const pick = async () => {
    const dir = await backend.pickFolder(t('sources.form.pickFolder'));
    if (dir) setLocation(dir);
  };

  const submit = async () => {
    if (!location.trim() || busy) return;
    setBusy(true);
    const before = new Set(useSources.getState().info?.sources.map((s) => s.id));
    const info = await apply(
      () =>
        backend.addSource({
          kind,
          location: location.trim(),
          name: name.trim() || null,
          channel: kind === 'git' ? channel : 'stable',
          branch: kind === 'git' && channel === 'continuous' ? branch.trim() || null : null,
          policy: policy || null,
          accountId: kind === 'git' ? accountId || null : null,
          scope,
          recursive: scope !== 'hooks' && recursive,
        }),
      t('sources.failed.add'),
    );
    setBusy(false);
    if (!info) return;
    const added = info.sources.find((s) => !before.has(s.id));
    if (added) notify.success(t('sources.notify.added', { name: added.name }));
    // Aucun tag de version : le moteur suit la branche par défaut à la place.
    if (added && kind === 'git' && channel === 'stable' && added.channel === 'continuous')
      notify.info(
        t('sources.notify.followsBranch', { name: added.name }),
        added.currentLabel ?? undefined,
      );
    onDone(added?.id ?? null);
  };

  return (
    <form
      className="sources-add"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h3>{t('sources.form.title')}</h3>
      <div className="sources-field">
        <span className="field-label">{t('sources.form.kind')}</span>
        <Segmented<SourceKind>
          value={kind}
          onChange={setKind}
          options={[
            { value: 'git', label: t('sources.kind.git') },
            { value: 'folder', label: t('sources.kind.folder') },
          ]}
        />
      </div>
      {kind === 'git' && hasAccounts && (
        <div className="sources-field">
          <span className="field-label">{t('sources.form.from')}</span>
          <Segmented<'accounts' | 'url'>
            value={from}
            onChange={setFrom}
            options={[
              { value: 'accounts', label: t('sources.form.fromAccounts') },
              { value: 'url', label: t('sources.form.fromUrl') },
            ]}
          />
        </div>
      )}
      {fromAccounts && (
        <AccountRepoPicker
          selectedUrl={location}
          onPick={(repo) => {
            setLocation(repo.httpsUrl);
            setAccountId(repo.accountId);
            setName((n) => n || repo.name);
          }}
        />
      )}
      <label className="sources-field" hidden={fromAccounts}>
        <span className="field-label">
          {kind === 'git' ? t('sources.form.url') : t('sources.form.folder')}
        </span>
        <span className="input-row">
          <input
            autoFocus
            className="input mono"
            value={location}
            spellCheck={false}
            placeholder={
              kind === 'git'
                ? t('sources.form.urlPlaceholder')
                : t('sources.form.folderPlaceholder')
            }
            onChange={(e) => setLocation(e.target.value)}
          />
          {kind === 'folder' && (
            <button
              type="button"
              className="btn"
              title={t('sources.form.pickFolder')}
              onClick={() => void pick()}
            >
              <FolderOpen size={14} />
            </button>
          )}
        </span>
      </label>
      <label className="sources-field">
        <span className="field-label">{t('sources.form.name')}</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {kind === 'git' && (
        <>
          <div className="sources-field">
            <span className="field-label">{t('sources.form.channel')}</span>
            <Segmented<SourceChannel>
              value={channel}
              onChange={setChannel}
              options={[
                { value: 'stable', label: t('sources.channel.stable') },
                { value: 'continuous', label: t('sources.channel.continuous') },
              ]}
            />
            <span className="faint sources-field-hint">{t(`sources.channelDesc.${channel}`)}</span>
          </div>
          {channel === 'continuous' && (
            <label className="sources-field">
              <span className="field-label">{t('sources.form.branch')}</span>
              <input
                className="input mono"
                value={branch}
                spellCheck={false}
                placeholder="main"
                onChange={(e) => setBranch(e.target.value)}
              />
            </label>
          )}
          {location.trim() && (
            <label className="sources-field">
              <span className="field-label">{t('sources.form.account')}</span>
              <AccountPicker
                target={remoteTarget(location.trim(), null)}
                value={accountId}
                onChange={setAccountId}
              />
            </label>
          )}
        </>
      )}
      <label className="sources-field">
        <span className="field-label">{t('sources.form.scope')}</span>
        <Select<SourceScope>
          value={scope}
          onChange={setScope}
          options={[
            { value: use, label: t(`sources.scope.${use}`) },
            { value: 'all', label: t('sources.scope.all') },
          ]}
        />
      </label>
      {scope !== 'hooks' && (
        <div className="sources-field">
          <span className="field-label">{t('sources.form.recursive')}</span>
          <Switch on={recursive} onChange={setRecursive} label={t('sources.recursiveLabel')} />
        </div>
      )}
      <label className="sources-field">
        <span className="field-label">{t('sources.form.policy')}</span>
        <Select<UpdatePolicy | ''>
          value={policy}
          onChange={setPolicy}
          options={[
            { value: '', label: t('sources.form.policyDefault') },
            { value: 'prompt', label: t('sources.policy.prompt') },
            { value: 'auto', label: t('sources.policy.auto') },
          ]}
        />
      </label>
      <div className="sources-add-actions">
        <button type="button" className="btn ghost" onClick={() => onDone(null)}>
          {t('sources.form.cancel')}
        </button>
        <button type="submit" className="btn primary" disabled={!location.trim() || busy}>
          {busy ? <Spinner size={12} /> : <Download size={14} />}{' '}
          {busy ? t('sources.form.adding') : t('sources.form.submit')}
        </button>
      </div>
    </form>
  );
}

/* ── Choix d'un dépôt dans les comptes ───────────────────────────────────── */

// Dépôts déjà lus par compte, le temps de la session (comme le dialogue de clonage).
const reposByAccount = new Map<string, RemoteRepo[]>();

/**
 * Dépôts accessibles avec les comptes de l'application (GitHub, GitLab, Azure DevOps…) :
 * compte, recherche, liste ; un clic choisit le dépôt (URL HTTPS et compte de la source).
 * Astuce React : `useDeferredValue` garde la saisie fluide pendant le filtrage.
 */
function AccountRepoPicker({
  selectedUrl,
  onPick,
}: {
  selectedUrl: string;
  onPick: (repo: RemoteRepo) => void;
}) {
  const t = useT();
  const accounts = useAccounts((s) => s.accounts);
  const [accountId, setAccountId] = useState(() => accounts[0]?.id ?? '');
  const [loaded, setLoaded] = useState<Record<string, RemoteRepo[] | { error: string }>>(() =>
    Object.fromEntries(reposByAccount),
  );
  const [query, setQuery] = useState('');
  const deferred = useDeferredValue(query);
  const current = loaded[accountId];

  useEffect(() => {
    if (!accountId || current) return;
    let cancelled = false;
    backend.remoteRepos(accountId).then(
      (list) => {
        reposByAccount.set(accountId, list);
        if (!cancelled) setLoaded((l) => ({ ...l, [accountId]: list }));
      },
      (e) => {
        if (!cancelled) setLoaded((l) => ({ ...l, [accountId]: { error: errorText(e) } }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [accountId, current]);

  const repos = Array.isArray(current) ? current : null;
  const shown = useMemo(() => {
    const q = deferred.trim().toLowerCase();
    return (repos ?? [])
      .filter((r) => !q || `${r.fullName} ${r.description ?? ''}`.toLowerCase().includes(q))
      .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
      .slice(0, 200);
  }, [repos, deferred]);

  return (
    <div className="sources-field sources-repo-picker">
      <span className="field-label">{t('sources.form.repository')}</span>
      <span className="input-row">
        <Select
          value={accountId}
          onChange={setAccountId}
          aria-label={t('sources.form.account')}
          options={accounts.map((a) => ({
            value: a.id,
            label: `${a.label || a.username} · ${a.host}`,
          }))}
        />
        <input
          className="input"
          value={query}
          placeholder={t('sources.form.searchRepos')}
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
        />
      </span>
      <div className="sources-repo-list" role="listbox">
        {!current ? (
          <div className="sources-repo-empty">
            <Spinner size={12} /> {t('sources.form.loadingRepos')}
          </div>
        ) : !repos ? (
          <div className="sources-repo-empty error">{(current as { error: string }).error}</div>
        ) : !shown.length ? (
          <div className="sources-repo-empty">{t('sources.form.noRepos')}</div>
        ) : (
          shown.map((r) => (
            <button
              key={`${r.accountId}:${r.fullName}`}
              type="button"
              role="option"
              aria-selected={selectedUrl === r.httpsUrl}
              className={`sources-repo${selectedUrl === r.httpsUrl ? ' active' : ''}`}
              onClick={() => onPick(r)}
            >
              <span className="sources-repo-name ellipsis">{r.fullName}</span>
              {r.private && <span className="badge">{t('sources.form.private')}</span>}
              {r.description && (
                <span className="sources-repo-desc ellipsis muted">{r.description}</span>
              )}
            </button>
          ))
        )}
      </div>
    </div>
  );
}

/* ── Une source ──────────────────────────────────────────────────────────── */

const STATUS_TONE = {
  'up-to-date': 'ok',
  'update-available': 'accent',
  error: 'error',
  conflict: 'warn',
  'not-installed': '',
} as const;

function SourceCard({
  use,
  place,
  source,
  info,
  open,
  onToggle,
  global,
  onGlobal,
}: {
  use: SourceUse;
  place?: SkillPlace;
  source: SourceView;
  info: SourcesInfo;
  open: boolean;
  onToggle: () => void;
  global: GlobalHooksInfo | null;
  onGlobal: (info: GlobalHooksInfo) => void;
}) {
  const t = useT();
  const checking = useSources((s) => s.checking);
  const version = source.currentLabel ?? source.current?.slice(0, 7);
  const set = (options: SourceOptions) =>
    void apply(() => backend.setSourceOptions(source.id, options)).then((info) => {
      // Une source qui ne sert plus aux hooks cesse d'être les hooks globaux.
      if (options.scope) void backend.globalHooksInfo().then(onGlobal, () => undefined);
      // Autre canal ou autre branche : la version visée est cherchée aussitôt (proposée
      // ou appliquée selon la politique), sans attendre « Vérifier ».
      if (info && (options.channel || options.branch !== undefined))
        void useSources.getState().check(source.id);
    });

  const remove = () =>
    confirm({
      title: t('sources.removeTitle', { name: source.name }),
      message: t('sources.removeMessage'),
      confirm: t('sources.remove'),
      danger: true,
      onConfirm: async () => {
        await apply(() => backend.removeSource(source.id));
        void backend.globalHooksInfo().then(onGlobal, () => undefined);
      },
    });

  return (
    <div className={`source-card${open ? ' open' : ''}`}>
      <button type="button" className="source-head" onClick={onToggle} aria-expanded={open}>
        <span className="source-icon">
          {source.kind === 'git' ? <GitBranch size={16} /> : <FolderTree size={16} />}
        </span>
        <span className="source-title">
          <strong className="ellipsis">
            {source.name}
            {source.scope === 'all' && (
              <span className="badge source-scope" title={t('sources.scopeAllHint')}>
                {t('sources.scope.allShort')}
              </span>
            )}
          </strong>
          <span className="source-location mono ellipsis" title={source.location}>
            {source.location}
          </span>
        </span>
        <span className="source-meta">
          <span className={`badge ${STATUS_TONE[source.status]}`}>
            {source.status === 'update-available' && source.availableLabel
              ? t('sources.available', { version: source.availableLabel })
              : t(`sources.status.${source.status}`)}
          </span>
          <span className="faint source-version" title={source.current ?? undefined}>
            {version ? t('sources.version', { version }) : t('sources.noVersion')}
            {source.kind === 'git' &&
              ` · ${t(source.channel === 'stable' ? 'sources.channel.stableShort' : 'sources.channel.continuousShort')}`}
          </span>
        </span>
        <ChevronDown size={15} className="source-chevron" />
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="source-body-wrap"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18 }}
          >
            <div className="source-body">
              <div className="source-actions">
                <span className="faint">
                  {source.lastCheck
                    ? t('sources.lastCheck', { time: relativeTime(source.lastCheck) })
                    : t('sources.neverChecked')}
                </span>
                <span className="grow" />
                <button
                  type="button"
                  className="btn small"
                  disabled={checking}
                  onClick={() => void useSources.getState().check(source.id)}
                >
                  <RefreshCw size={13} /> {t('sources.check')}
                </button>
                {source.canRollback && source.previousLabel && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => void apply(() => backend.rollbackSource(source.id))}
                  >
                    <History size={13} /> {t('sources.rollback', { version: source.previousLabel })}
                  </button>
                )}
                <button type="button" className="btn small ghost danger-text" onClick={remove}>
                  <Trash2 size={13} /> {t('sources.remove')}
                </button>
              </div>

              {source.lastError && (
                <div className="source-error">
                  <CircleAlert size={14} />
                  <span>{describeError(source.lastError, t)}</span>
                </div>
              )}

              {source.available && <UpdatePanel source={source} />}

              <ContentPanel
                use={use}
                place={place}
                source={source}
                info={info}
                global={global}
                onGlobal={onGlobal}
                onOptions={set}
              />

              {place !== 'global' && <UsedInPanel sourceId={source.id} />}

              <div className="source-settings">
                <h4>{t('sources.settings')}</h4>
                <Setting title={t('sources.form.scope')} desc={t('sources.scopeDesc')}>
                  <Select<SourceScope>
                    value={source.scope}
                    onChange={(scope) => set({ scope })}
                    options={(['all', 'skills', 'hooks'] as const).map((value) => ({
                      value,
                      label: t(`sources.scope.${value}`),
                    }))}
                  />
                </Setting>
                {source.scope !== 'hooks' && (
                  <Setting title={t('sources.form.recursive')} desc={t('sources.recursiveDesc')}>
                    <Switch
                      on={source.recursive}
                      onChange={(recursive) => set({ recursive })}
                      label={t('sources.recursiveLabel')}
                    />
                  </Setting>
                )}
                {source.kind === 'git' && (
                  <Setting
                    title={t('sources.form.channel')}
                    desc={t(`sources.channelDesc.${source.channel}`)}
                  >
                    <Segmented<SourceChannel>
                      value={source.channel}
                      onChange={(channel) => set({ channel })}
                      options={[
                        { value: 'stable', label: t('sources.channel.stable') },
                        { value: 'continuous', label: t('sources.channel.continuous') },
                      ]}
                    />
                  </Setting>
                )}
                {source.kind === 'git' && source.channel === 'continuous' && (
                  <Setting title={t('sources.branchTitle')} desc={t('sources.branchDesc')}>
                    <BranchField
                      key={source.branch ?? ''}
                      source={source}
                      onChange={(branch) => set({ branch })}
                    />
                  </Setting>
                )}
                <Setting
                  title={t('sources.form.policy')}
                  desc={t(
                    source.policy === 'auto'
                      ? 'sources.policy.autoDesc'
                      : 'sources.policy.promptDesc',
                  )}
                >
                  <Segmented<UpdatePolicy>
                    value={source.policy}
                    onChange={(policy) => set({ policy })}
                    options={[
                      { value: 'prompt', label: t('sources.policy.prompt') },
                      { value: 'auto', label: t('sources.policy.auto') },
                    ]}
                  />
                </Setting>
                {/* Ajouts appliqués sans validation (les hooks restent toujours retenus). */}
                {source.policy === 'auto' &&
                  source.scope !== 'hooks' &&
                  ACCEPT_KINDS.map((kind) => (
                    <Setting
                      key={kind}
                      title={t(`sources.accept.${kind}`)}
                      desc={t(`sources.accept.${kind}Desc`)}
                    >
                      <Switch
                        on={source.autoAccept[kind]}
                        onChange={(on) => set({ autoAccept: { ...source.autoAccept, [kind]: on } })}
                        label={t(`sources.accept.${kind}`)}
                      />
                    </Setting>
                  ))}
                {source.kind === 'git' && (
                  <Setting title={t('sources.signedTags')} desc={t('sources.signedTagsSoon')}>
                    <Switch on={false} onChange={() => undefined} label={t('sources.signedTags')} />
                  </Setting>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Branche suivie (canal continu) : texte libre, avec les branches de la copie locale en
 * suggestions (lues à la première ouverture). Vide : branche par défaut du dépôt.
 */
function BranchField({
  source,
  onChange,
}: {
  source: SourceView;
  onChange: (branch: string) => void;
}) {
  const t = useT();
  const [value, setValue] = useState(source.branch ?? '');
  const [branches, setBranches] = useState<string[]>([]);
  // Dernière valeur envoyée : un choix dans la liste puis la sortie du champ ne
  // l'enregistrent qu'une fois (astuce React : une ref, sans redessiner). Branche
  // enregistrée changée ailleurs : le champ est remonté (`key` côté parent).
  const sent = useRef(source.branch ?? '');
  useEffect(() => {
    let alive = true;
    backend.sourceBranches(source.id).then(
      (list) => alive && setBranches(list),
      () => undefined,
    );
    return () => {
      alive = false;
    };
    // Relues quand une vérification a récupéré de nouvelles branches.
  }, [source.id, source.lastCheck]);
  const commit = (next: string) => {
    const clean = next.trim();
    if (clean === sent.current) return;
    sent.current = clean;
    onChange(clean);
  };
  return (
    <Combobox
      className="input mono source-branch"
      value={value}
      suggestions={branches}
      placeholder={branches[0] ?? 'main'}
      spellCheck={false}
      aria-label={t('sources.form.branch')}
      onChange={setValue}
      onPick={commit}
      onBlur={() => commit(value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit(value);
      }}
    />
  );
}

/**
 * Dépôts (ouverts ou récents) où des éléments de la source sont déployés, d'après le
 * dernier passage sur les dépôts ; un clic ouvre leur page « Assistants IA ».
 */
function UsedInPanel({ sourceId }: { sourceId: string }) {
  const t = useT();
  const summaries = useRepoSources((s) => s.summaries);
  const aliases = useTabs((s) => s.aliases);
  const repos = Object.values(summaries).filter((s) => s.sources.includes(sourceId));
  return (
    <div className="source-block source-used">
      <h4>
        <FolderGit2 size={14} /> {t('sources.repo.usedIn')}
      </h4>
      {repos.length ? (
        <ul className="source-used-list">
          {repos.map((r) => (
            <li key={r.path}>
              <button
                type="button"
                className="link-btn ellipsis"
                title={`${r.path}\n${t('sources.repo.openRepoAi', { name: aliases[r.path] ?? repoName(r.path) })}`}
                onClick={() => repoSourcesActions.show(r.path)}
              >
                {aliases[r.path] ?? repoName(r.path)}
              </button>
              <span className="mono faint ellipsis">{r.path}</span>
              {r.pending > 0 && (
                <span className="badge source-used-pending">
                  {t('sources.repo.usedInPending', { count: r.pending })}
                </span>
              )}
              {r.conflicts > 0 && (
                <span className="badge source-used-conflicts">
                  {t('sources.repo.usedInConflicts', { count: r.conflicts })}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="faint">{t('sources.repo.usedInNone')}</p>
      )}
    </div>
  );
}

/** Ajouts qu'une mise à jour automatique peut appliquer sans validation (réglables). */
const ACCEPT_KINDS = [
  'skills',
  'tools',
  'executables',
] as const satisfies readonly (keyof AutoAccept)[];

/** Version disponible : journal des changements et « Mettre à jour ». */
function UpdatePanel({ source }: { source: SourceView }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const update = async () => {
    setBusy(true);
    await apply(
      () => backend.updateSource(source.id),
      t('sources.failed.update', { name: source.name }),
    );
    setBusy(false);
  };
  return (
    <div className="source-update">
      <div className="source-update-head">
        <Sparkles size={15} />
        <strong>{t('sources.available', { version: source.availableLabel ?? '' })}</strong>
        <span className="grow" />
        <button
          type="button"
          className="btn small primary"
          disabled={busy}
          onClick={() => void update()}
        >
          {busy ? <Spinner size={12} /> : <Download size={13} />}{' '}
          {t('sources.updateTo', { version: source.availableLabel ?? '' })}
        </button>
      </div>
      {source.review?.length ? (
        <div className="source-review" role="alert">
          <ShieldAlert size={14} />
          <div>
            <strong>{t('sources.review.title')}</strong>
            <ul>
              {source.review.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <span className="faint">{t('sources.review.hint')}</span>
          </div>
        </div>
      ) : null}
      {source.changelog.length ? (
        <ul className="source-changelog">
          {source.changelog.slice(0, 10).map((c) => (
            <li key={c.id}>
              <span className="mono faint">{c.id.slice(0, 7)}</span>
              <span className="ellipsis grow" title={c.summary}>
                {c.summary}
              </span>
              <span className="faint source-change-meta">
                {c.author} · {relativeTime(c.time)}
              </span>
            </li>
          ))}
          {source.changelog.length > 10 && <li className="faint">{t('sources.changelogMore')}</li>}
        </ul>
      ) : (
        <p className="faint">{t('sources.changelogEmpty')}</p>
      )}
    </div>
  );
}

/** Hooks (hooks globaux) et skills (déploiement chez l'utilisateur) d'une source. */
function ContentPanel({
  use,
  place,
  source,
  info,
  global,
  onGlobal,
  onOptions,
}: {
  use: SourceUse;
  place?: SkillPlace;
  source: SourceView;
  info: SourcesInfo;
  global: GlobalHooksInfo | null;
  onGlobal: (info: GlobalHooksInfo) => void;
  onOptions: (options: SourceOptions) => void;
}) {
  const t = useT();
  const usedForHooks = global?.source === source.id;
  const { content } = source;

  // Hooks globaux changés : les dépôts déjà affichés relisent leurs hooks.
  const switchHooks = async (id: string | null) => {
    const next = await attempt(t('sources.failed.action'), () => backend.useSourceHooks(id));
    if (!next) return;
    onGlobal(next);
    if (id) notify.success(t('sources.useHooksDone', { name: source.name }));
    const { infos, load } = useHooks.getState();
    await Promise.all(Object.keys(infos).map((path) => load(path)));
  };

  const toggleSkill = (dir: string, on: boolean) =>
    onOptions({
      excluded: on ? source.excluded.filter((d) => d !== dir) : [...source.excluded, dir],
    });
  const toggleTarget = (target: SkillTarget, on: boolean) =>
    onOptions({
      targets: on ? [...source.targets, target] : source.targets.filter((x) => x !== target),
    });
  const dirOf = (target: SkillTarget) => targetDir(info, target);

  return (
    <div className="source-content">
      {use === 'hooks' && (
        <div className="source-block">
          <h4>
            <Webhook size={14} /> {t('sources.hooksTitle')}
            <span className="grow" />
            {/* Onglet « Spécifiques » : les hooks vont dans les dépôts, pas dans le global. */}
            {content.hooks.length > 0 &&
              place !== 'repo' &&
              (usedForHooks ? (
                <>
                  <span className="badge ok">
                    <CircleCheck size={11} /> {t('sources.usedHooks')}
                  </span>
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => void switchHooks(null)}
                  >
                    {t('sources.stopHooks')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => void switchHooks(source.id)}
                >
                  <Link2 size={13} /> {t('sources.useHooks')}
                </button>
              ))}
          </h4>
          {content.hooks.length ? (
            <div className="source-chips">
              {content.hooks.map((h) => (
                <span key={h} className="badge mono">
                  {h}
                </span>
              ))}
            </div>
          ) : (
            <p className="faint">{t('sources.hooksNone')}</p>
          )}
        </div>
      )}

      {use === 'skills' && place === 'repo' && (
        <div className="source-block">
          <h4>
            <Sparkles size={14} /> {t('sources.skillsTitle')}
          </h4>
          {content.skills.length ? (
            <div className="source-chips">
              {content.skills.map((skill) => (
                <span key={skill.dir} className="badge mono" title={skill.description ?? undefined}>
                  {skill.dir}
                </span>
              ))}
            </div>
          ) : (
            <p className="faint">{t('sources.skillsNone')}</p>
          )}
          {content.instructions > 0 && (
            <p className="faint">{t('sources.instructions', { count: content.instructions })}</p>
          )}
        </div>
      )}

      {use === 'skills' && place !== 'repo' && (
        <div className="source-block">
          <h4>
            <Sparkles size={14} /> {t('sources.skillsTitle')}
          </h4>
          {content.skills.length ? (
            <>
              <div className="source-targets">
                <span className="faint">{t('sources.targetsTitle')}</span>
                {SKILL_TARGETS.map((target) => (
                  <label key={target} className="source-target" title={dirOf(target)}>
                    <Switch
                      on={source.targets.includes(target)}
                      onChange={(on) => toggleTarget(target, on)}
                      label={`${t(`sources.target.${target}`)} (${skillDir(target)})`}
                    />
                    <span>{t(`sources.target.${target}`)}</span>
                    <span className="mono faint source-target-dir">{skillDir(target)}</span>
                  </label>
                ))}
              </div>
              <p className="faint source-targets-desc">{t('sources.targetsDesc')}</p>
              <ul className="source-skills">
                {content.skills.map((skill) => {
                  const included = !source.excluded.includes(skill.dir);
                  const deployed = source.deployments.filter((d) => d.skill === skill.dir);
                  return (
                    <li key={skill.dir} className={included ? undefined : 'excluded'}>
                      <input
                        type="checkbox"
                        checked={included}
                        aria-label={t('sources.skillInclude', { name: skill.name })}
                        onChange={(e) => toggleSkill(skill.dir, e.target.checked)}
                      />
                      <span className="source-skill-text">
                        <span className="mono">{skill.dir}</span>
                        {skill.description && (
                          <span className="faint ellipsis" title={skill.description}>
                            {skill.description}
                          </span>
                        )}
                      </span>
                      <span className="source-skill-states">
                        {deployed.map((d) => (
                          <DeploymentBadge key={d.target} deployment={d} />
                        ))}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <Conflicts source={source} dirOf={dirOf} />
            </>
          ) : (
            <p className="faint">{t('sources.skillsNone')}</p>
          )}
          {content.instructions > 0 && (
            <p className="faint">{t('sources.instructions', { count: content.instructions })}</p>
          )}
        </div>
      )}
    </div>
  );
}

function DeploymentBadge({ deployment: d }: { deployment: DeploymentView }) {
  const t = useT();
  const ok = d.status === 'ok';
  const tone = ok ? 'ok' : d.status === 'kept' ? '' : 'warn';
  const mode = d.mode ? ` (${t(`sources.deploy.mode.${d.mode}`)})` : '';
  const title =
    d.status === 'foreign'
      ? t('sources.deploy.foreign', { skill: d.skill, dir: d.path })
      : `${t(`sources.deploy.${d.status}`)}${mode} · ${d.path}`;
  return (
    <span className={`badge ${tone}`} title={title}>
      {ok ? <CircleCheck size={11} /> : <TriangleAlert size={11} />}
      {t(`sources.target.${d.target}`)}
    </span>
  );
}

/** Copies modifiées sur place et dossiers étrangers : expliqués, avec les choix possibles. */
function Conflicts({
  source,
  dirOf,
}: {
  source: SourceView;
  dirOf: (target: SkillTarget) => string;
}) {
  const t = useT();
  const problems = source.deployments.filter((d) =>
    ['modified', 'foreign', 'orphan', 'failed'].includes(d.status),
  );
  if (!problems.length) return null;
  const resolve = (d: DeploymentView, keep: boolean) =>
    void apply(() => backend.resolveSourceSkill(source.id, d.skill, d.target, keep));
  return (
    <ul className="source-conflicts">
      {problems.map((d) => (
        <li key={`${d.skill}|${d.target}`}>
          <TriangleAlert size={14} />
          <span className="grow">
            <strong className="mono">{d.skill}</strong> · {t(`sources.target.${d.target}`)} —{' '}
            {d.status === 'foreign'
              ? t('sources.deploy.foreign', { skill: d.skill, dir: dirOf(d.target) })
              : t(`sources.deploy.${d.status}`)}
            {d.detail && <span className="faint"> ({d.detail})</span>}
          </span>
          {(d.status === 'modified' || d.status === 'orphan') && (
            <span className="source-conflict-actions">
              <button type="button" className="btn small" onClick={() => resolve(d, true)}>
                {t('sources.deploy.keepMine')}
              </button>
              <button type="button" className="btn small" onClick={() => resolve(d, false)}>
                {t('sources.deploy.replace')}
              </button>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
