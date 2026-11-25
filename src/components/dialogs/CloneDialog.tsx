import {
  CircleAlert,
  ClipboardCheck,
  GitBranch,
  Copy,
  Download,
  ExternalLink,
  GitFork,
  Link2,
  Filter,
  Lock,
  RefreshCw,
  Search,
  UserPlus,
} from 'lucide-react';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { cloneFromText } from '../../lib/cloneLinks';
import { openLink } from '../../lib/openLink';
import { hueOf, relativeTime } from '../../lib/format';
import { openRepo, openRepoView } from '../../lib/open';
import { linkProvidedHooks } from '../../store/hooks';
import type { RemoteRepo } from '../../lib/types';
import { useAccounts } from '../../store/accounts';
import { useSettings } from '../../store/settings';
import { errorText, notify, withProgress } from '../../store/toasts';
import { openMenu } from '../Menu';
import { useUi } from '../../store/ui';
import { rescanWorkspacesOf } from '../../store/workspaces';
import { Empty, Field, Modal, Segmented, Spinner } from '../ui';
import type { DialogProps } from './Dialogs';
import { AccountPicker } from './common';
import { FolderInput } from './SimpleDialogs';

/** Dernier segment d'une URL de dépôt, sans `.git` (nom de dossier proposé). */
const folderFromUrl = (url: string) =>
  (
    url
      .trim()
      .replace(/[\\/]+$/, '')
      .split(/[\\/:]/)
      .pop() ?? ''
  ).replace(/\.git$/i, '');

/** Couleur stable d'un langage, parmi celles des branches du thème. */
const langColor = (language: string) => `var(--lane-${hueOf(language) % 10})`;

type Source = 'repos' | 'url';
type Protocol = 'https' | 'ssh';

/** Dépôts d'un compte, gardés le temps de la session (rouvrir le dialogue est instantané). */
const repoCache = new Map<string, RemoteRepo[]>();

export function CloneDialog({ dialog, open, onClose }: DialogProps<'clone'>) {
  const t = useT();
  const { accounts, loaded, load } = useAccounts();
  const cloneDir = useSettings((s) => s.cloneDir);
  const openDialog = useUi((s) => s.open);

  const [source, setSource] = useState<Source>(dialog.url ? 'url' : 'repos');
  const [accountId, setAccountId] = useState<string | null>(null);
  // Dépôts chargés par compte (`error` si le chargement a échoué) ; absent : en cours.
  const [loadedRepos, setLoadedRepos] = useState<
    Record<string, { repos: RemoteRepo[] | null; error: string | null }>
  >(() => Object.fromEntries([...repoCache].map(([id, repos]) => [id, { repos, error: null }])));
  // Incrémenté par « Recharger » : relance le chargement du compte courant.
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<RemoteRepo | null>(null);
  const [protocol, setProtocol] = useState<Protocol>('https');
  const [url, setUrl] = useState(dialog.url ?? '');
  const [branch, setBranch] = useState(dialog.branch ?? '');
  // Origine de l'URL préremplie (lien d'application ou presse-papier), pour le signaler.
  const [origin, setOrigin] = useState(dialog.origin);
  const fromClipboard = useSettings((s) => s.cloneFromClipboard);
  // Saisie commencée avant la lecture du presse-papier : elle n'est pas remplacée.
  const typed = useRef(false);
  const [parent, setParent] = useState(cloneDir);
  const [name, setName] = useState<string | null>(null);
  const [withSubmodules, setWithSubmodules] = useState(true);
  // Les hooks exécutent du code : désactivé par défaut.
  const [withHooks, setWithHooks] = useState(false);

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  // Comme TortoiseGit : une URL de dépôt dans le presse-papier préremplit le dialogue
  // (sauf si un lien en fournit déjà une). Lu une fois, à l'ouverture.
  useEffect(() => {
    if (dialog.url || !fromClipboard) return;
    let alive = true;
    void backend.readClipboard().then((text) => {
      const link = text ? cloneFromText(text) : null;
      // L'utilisateur a déjà commencé à saisir : on ne remplace rien.
      if (!alive || !link || typed.current) return;
      setSource('url');
      setUrl(link.url);
      setBranch(link.branch ?? '');
      setOrigin('clipboard');
    });
    return () => {
      alive = false;
    };
  }, [dialog.url, fromClipboard]);

  // Premier compte par défaut (et onglet URL s'il n'y en a aucun).
  const firstAccount = accounts[0]?.id ?? null;
  const effectiveAccount = accountId ?? firstAccount;
  const effectiveSource: Source = loaded && !accounts.length ? 'url' : source;

  useEffect(() => {
    if (!cloneDir) void backend.defaultCloneDir().then((dir) => setParent((p) => p || dir));
  }, [cloneDir]);

  // Filtre des noms de dépôts du compte (appliqué par le moteur), sauf « Tout afficher ».
  const accountFilter = accounts.find((a) => a.id === effectiveAccount)?.repoFilter ?? '';
  const [showAll, setShowAll] = useState(false);
  const unfiltered = showAll && !!accountFilter;
  const cacheKey = effectiveAccount ? `${effectiveAccount}${unfiltered ? '|all' : ''}` : null;
  const current = cacheKey ? loadedRepos[cacheKey] : undefined;
  const repos = current?.repos ?? null;
  const error = current?.error ?? null;
  const loading = !!effectiveAccount && !current;

  // Astuce React : l'effet ne fait que lancer la requête ; l'état n'est modifié qu'à
  // l'arrivée de la réponse (« en cours » se déduit de l'absence de résultat).
  useEffect(() => {
    if (!effectiveAccount || !cacheKey || effectiveSource !== 'repos' || current) return;
    let cancelled = false;
    backend.remoteRepos(effectiveAccount, unfiltered).then(
      (list) => {
        repoCache.set(cacheKey, list);
        if (!cancelled) {
          setLoadedRepos((r) => ({ ...r, [cacheKey]: { repos: list, error: null } }));
        }
      },
      (e) => {
        if (!cancelled) {
          setLoadedRepos((r) => ({
            ...r,
            [cacheKey]: { repos: null, error: errorText(e) },
          }));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [effectiveAccount, cacheKey, unfiltered, effectiveSource, current, reload]);

  const refetch = () => {
    if (!cacheKey) return;
    repoCache.delete(cacheKey);
    setLoadedRepos((r) => {
      const next = { ...r };
      delete next[cacheKey];
      return next;
    });
    setReload((n) => n + 1);
  };

  // Astuce React : `useDeferredValue` garde la saisie fluide pendant le filtrage d'une
  // longue liste (le filtrage se fait avec un temps de retard, en basse priorité).
  const deferredQuery = useDeferredValue(query);
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const list = (repos ?? []).slice().sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
    if (!q) return list;
    return list.filter((r) =>
      [r.fullName, r.description ?? '', r.language ?? ''].some((text) =>
        text.toLowerCase().includes(q),
      ),
    );
  }, [repos, deferredQuery]);

  const cloneUrl =
    effectiveSource === 'url'
      ? url.trim()
      : selected
        ? protocol === 'ssh' && selected.sshUrl
          ? selected.sshUrl
          : selected.httpsUrl
        : '';
  const folder = name ?? folderFromUrl(cloneUrl);
  const valid = !!cloneUrl && !!parent.trim() && !!folder.trim();

  // Astuce React : une ref garde les dernières valeurs (`clone`, `protocol`) pour que
  // `pick` reste la même fonction d'un rendu à l'autre : les lignes (`memo`) ne se
  // redessinent pas à chaque frappe dans le formulaire.
  const latest = useRef({ clone: (_url: string) => Promise.resolve(), protocol });
  const pick = useCallback((r: RemoteRepo, action: 'select' | 'clone') => {
    setSelected(r);
    if (action === 'select') setName(null);
    else {
      const { clone: run, protocol: p } = latest.current;
      void run(p === 'ssh' && r.sshUrl ? r.sshUrl : r.httpsUrl);
    }
  }, []);
  const clone = async (target = cloneUrl) => {
    const dirName = name ?? folderFromUrl(target);
    if (!target || !parent.trim() || !dirName) return;
    onClose();
    const path = await withProgress(
      t('dialogs.clone.progress', { name: dirName }),
      t('dialogs.clone.done', { name: dirName }),
      (opId) =>
        backend.clone(
          {
            url: target,
            parent: parent.trim(),
            name: dirName,
            accountId:
              effectiveSource === 'repos'
                ? (effectiveAccount ?? undefined)
                : target === dialog.url
                  ? dialog.accountId
                  : undefined,
            submodules: withSubmodules,
            branch: effectiveSource === 'url' ? branch.trim() || undefined : undefined,
            engine: useSettings.getState().gitEngine,
          },
          opId,
        ),
    );
    if (path) rescanWorkspacesOf(path);
    if (path && withHooks) await linkProvidedHooks(path);
    // Clone demandé pour relire une PR (panneau de l'organisation) : la relecture s'ouvre.
    if (path && dialog.then) await openRepoView(path, dialog.then);
    // Réglage « Afficher le README après un clonage » : le dépôt s'ouvre sur son README.
    else if (path && useSettings.getState().readmeAfterClone && (await hasReadme(path)))
      await openRepoView(path, { kind: 'readme', file: null });
    else if (path) await openRepo(path);
  };
  useEffect(() => {
    latest.current = { clone: (url: string) => clone(url), protocol };
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('dialogs.clone.title')}
      icon={<Download size={18} />}
      width={720}
      className="clone-dialog"
      footer={
        <>
          <span className="footer-hint mono ellipsis" title={cloneUrl}>
            {cloneUrl}
          </span>
          <button type="button" className="btn ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!valid}
            onClick={() => void clone()}
          >
            <Download size={15} />
            {t('dialogs.clone.submit')}
          </button>
        </>
      }
    >
      <div className="clone-top">
        <Segmented<Source>
          value={effectiveSource}
          onChange={setSource}
          options={[
            { value: 'repos', label: t('dialogs.clone.myRepos') },
            { value: 'url', label: t('dialogs.clone.url') },
          ]}
        />
        {effectiveSource === 'repos' && accounts.length > 0 && (
          <div className="clone-account">
            <AccountPicker
              accounts={accounts}
              value={effectiveAccount}
              onChange={(id) => {
                setAccountId(id);
                setSelected(null);
                setQuery('');
              }}
            />
            <button
              type="button"
              className="icon-btn"
              title={t('dialogs.clone.reload')}
              disabled={loading || !effectiveAccount}
              onClick={refetch}
            >
              <RefreshCw size={15} className={loading ? 'spinning' : ''} />
            </button>
          </div>
        )}
      </div>

      {effectiveSource === 'repos' ? (
        accounts.length === 0 ? (
          <Empty icon={<UserPlus size={30} />} title={t('dialogs.clone.noAccount')}>
            <p>{t('dialogs.clone.noAccountBody')}</p>
            <button
              type="button"
              className="btn primary"
              onClick={() => openDialog({ kind: 'accounts' })}
            >
              <UserPlus size={15} />
              {t('dialogs.clone.addAccount')}
            </button>
          </Empty>
        ) : (
          <div className="clone-browser">
            <div className="search-box">
              <Search size={15} />
              <input
                autoFocus
                className="search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('dialogs.clone.search')}
                spellCheck={false}
              />
              {repos && (
                <span className="faint search-count">
                  {filtered.length} / {repos.length}
                </span>
              )}
            </div>
            {accountFilter && (
              <div className="clone-account-filter faint">
                <Filter size={12} />
                <span className="ellipsis">
                  {unfiltered
                    ? t('dialogs.clone.filterOff')
                    : t('dialogs.clone.filterOn', { filter: accountFilter })}
                </span>
                <button type="button" className="link-btn" onClick={() => setShowAll(!showAll)}>
                  {unfiltered ? t('dialogs.clone.applyFilter') : t('dialogs.clone.showAll')}
                </button>
              </div>
            )}
            <div className="repo-list" role="listbox">
              {loading && !repos ? (
                <div className="list-placeholder">
                  <Spinner size={18} /> {t('dialogs.clone.loading')}
                </div>
              ) : error ? (
                <div className="list-placeholder error-text">
                  <CircleAlert size={16} /> {error}
                </div>
              ) : filtered.length === 0 ? (
                <div className="list-placeholder faint">{t('dialogs.clone.noMatch')}</div>
              ) : (
                <RepoList repos={filtered} selected={selected?.fullName ?? null} onPick={pick} />
              )}
            </div>
          </div>
        )
      ) : (
        <div className="clone-url">
          <Field
            label={t('dialogs.clone.urlLabel')}
            help={
              origin ? (
                <span className="clone-origin">
                  {origin === 'link' ? <ExternalLink size={12} /> : <ClipboardCheck size={12} />}
                  {t(origin === 'link' ? 'dialogs.clone.fromLink' : 'dialogs.clone.fromClipboard')}
                </span>
              ) : (
                t('dialogs.clone.urlHelp')
              )
            }
          >
            <div className="input-icon">
              <Link2 size={15} />
              <input
                autoFocus
                className="input mono"
                value={url}
                onChange={(e) => {
                  typed.current = true;
                  setUrl(e.target.value);
                  setName(null);
                  setOrigin(undefined);
                }}
                spellCheck={false}
                placeholder={t('dialogs.clone.urlPlaceholder')}
              />
            </div>
          </Field>
          <Field label={t('dialogs.clone.branch')}>
            <div className="input-icon">
              <GitBranch size={15} />
              <input
                className="input mono"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                spellCheck={false}
                placeholder={t('dialogs.clone.branchPlaceholder')}
              />
            </div>
          </Field>
        </div>
      )}

      <div className="clone-target">
        <Field label={t('dialogs.clone.parent')}>
          <FolderInput value={parent} onChange={setParent} title={t('dialogs.clone.parentPick')} />
        </Field>
        <Field label={t('dialogs.clone.folderName')}>
          <input
            className="input mono"
            value={folder}
            onChange={(e) => setName(e.target.value)}
            spellCheck={false}
          />
        </Field>
        {effectiveSource === 'repos' && (
          <Field label={t('dialogs.clone.protocol')}>
            <Segmented<Protocol>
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
      <label className="check" title={t('submodules.cloneHelp')}>
        <input
          type="checkbox"
          checked={withSubmodules}
          onChange={(e) => setWithSubmodules(e.target.checked)}
        />
        {t('submodules.clone')}
      </label>
      <label className="check" title={t('hooks.cloneHint')}>
        <input
          type="checkbox"
          checked={withHooks}
          onChange={(e) => setWithHooks(e.target.checked)}
        />
        {t('hooks.cloneOption')}
      </label>
    </Modal>
  );
}

/**
 * Dépôts du compte : liste virtualisée (un compte peut en avoir des milliers) ; seules les
 * lignes visibles existent, et une ligne ne se redessine que si elle change.
 */
function RepoList({
  repos,
  selected,
  onPick,
}: {
  repos: RemoteRepo[];
  selected: string | null;
  onPick: (repo: RemoteRepo, action: 'select' | 'clone') => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: repos.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 52,
    getItemKey: (i) => repos[i].fullName,
    overscan: 10,
  });
  return (
    <div className="repo-list-scroll" ref={scrollRef}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((v) => {
          const repo = repos[v.index];
          return (
            <div
              key={v.key}
              data-index={v.index}
              ref={virtualizer.measureElement}
              className="repo-list-row"
              style={{ transform: `translateY(${v.start}px)` }}
            >
              <RepoRow repo={repo} selected={selected === repo.fullName} onPick={onPick} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

const RepoRow = memo(function RepoRow({
  repo: r,
  selected,
  onPick,
}: {
  repo: RemoteRepo;
  selected: boolean;
  onPick: (repo: RemoteRepo, action: 'select' | 'clone') => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      className={`repo-item${selected ? ' selected' : ''}`}
      onClick={() => onPick(r, 'select')}
      onDoubleClick={() => onPick(r, 'clone')}
      onContextMenu={(e) => {
        onPick(r, 'select');
        const copy = (text: string) => {
          void navigator.clipboard.writeText(text);
          notify.flash(t('dialogs.menus.copied'));
        };
        openMenu(e, [
          `#${r.fullName}`,
          {
            label: t('dialogs.menus.clone'),
            icon: <Download size={15} />,
            onClick: () => onPick(r, 'clone'),
          },
          {
            label: t('dialogs.menus.openWeb'),
            icon: <ExternalLink size={15} />,
            onClick: () => void openLink(r.webUrl),
          },
          '-',
          {
            label: t('dialogs.menus.copyHttps'),
            icon: <Copy size={15} />,
            onClick: () => copy(r.httpsUrl),
          },
          r.sshUrl && {
            label: t('dialogs.menus.copySsh'),
            icon: <Copy size={15} />,
            onClick: () => copy(r.sshUrl!),
          },
        ]);
      }}
    >
      <div className="repo-item-main">
        <div className="repo-item-name">
          <span className="faint">{r.owner}/</span>
          <strong>{r.name}</strong>
          {r.private && (
            <span className="badge" title={t('dialogs.clone.privateTitle')}>
              <Lock size={10} /> {t('dialogs.clone.private')}
            </span>
          )}
          {r.fork && (
            <span className="badge" title="Fork">
              <GitFork size={10} /> {t('dialogs.clone.fork')}
            </span>
          )}
        </div>
        {r.description && <div className="repo-item-desc ellipsis">{r.description}</div>}
      </div>
      <div className="repo-item-meta">
        {r.language && (
          <span className="lang">
            <span className="lang-dot" style={{ background: langColor(r.language) }} />
            {r.language}
          </span>
        )}
        {r.updatedAt && <span className="faint">{relativeTime(r.updatedAt)}</span>}
      </div>
    </button>
  );
});

/** Le dépôt a-t-il un README ? (un échec de lecture vaut « non »). */
const hasReadme = (path: string) =>
  backend.readme(path).then(
    (found) => !!found,
    () => false,
  );
