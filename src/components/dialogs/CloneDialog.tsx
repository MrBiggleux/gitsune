import { AnimatePresence, motion } from 'motion/react';
import {
  CircleAlert,
  Download,
  GitFork,
  Link2,
  Lock,
  RefreshCw,
  Search,
  UserPlus,
} from 'lucide-react';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { backend } from '../../lib/backend';
import { hueOf, relativeTime } from '../../lib/format';
import { openRepo } from '../../lib/open';
import type { RemoteRepo } from '../../lib/types';
import { useAccounts } from '../../store/accounts';
import { useSettings } from '../../store/settings';
import { errorText, withProgress } from '../../store/toasts';
import { useUi } from '../../store/ui';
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
  const [parent, setParent] = useState(cloneDir);
  const [name, setName] = useState<string | null>(null);

  useEffect(() => {
    if (!loaded) void load();
  }, [loaded, load]);

  // Premier compte par défaut (et onglet URL s'il n'y en a aucun).
  const firstAccount = accounts[0]?.id ?? null;
  const effectiveAccount = accountId ?? firstAccount;
  const effectiveSource: Source = loaded && !accounts.length ? 'url' : source;

  useEffect(() => {
    if (!cloneDir) void backend.defaultCloneDir().then((dir) => setParent((p) => p || dir));
  }, [cloneDir]);

  const current = effectiveAccount ? loadedRepos[effectiveAccount] : undefined;
  const repos = current?.repos ?? null;
  const error = current?.error ?? null;
  const loading = !!effectiveAccount && !current;

  // Astuce React : l'effet ne fait que lancer la requête ; l'état n'est modifié qu'à
  // l'arrivée de la réponse (« en cours » se déduit de l'absence de résultat).
  useEffect(() => {
    if (!effectiveAccount || effectiveSource !== 'repos' || current) return;
    let cancelled = false;
    backend.remoteRepos(effectiveAccount).then(
      (list) => {
        repoCache.set(effectiveAccount, list);
        if (!cancelled) {
          setLoadedRepos((r) => ({ ...r, [effectiveAccount]: { repos: list, error: null } }));
        }
      },
      (e) => {
        if (!cancelled) {
          setLoadedRepos((r) => ({
            ...r,
            [effectiveAccount]: { repos: null, error: errorText(e) },
          }));
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [effectiveAccount, effectiveSource, current, reload]);

  const refetch = () => {
    if (!effectiveAccount) return;
    repoCache.delete(effectiveAccount);
    setLoadedRepos((r) => {
      const next = { ...r };
      delete next[effectiveAccount];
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
      [r.fullName, r.description ?? '', r.language ?? ''].some((t) => t.toLowerCase().includes(q)),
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

  const clone = async (target = cloneUrl) => {
    const dirName = name ?? folderFromUrl(target);
    if (!target || !parent.trim() || !dirName) return;
    onClose();
    const path = await withProgress(`Clonage de ${dirName}`, `${dirName} cloné`, (opId) =>
      backend.clone(
        {
          url: target,
          parent: parent.trim(),
          name: dirName,
          accountId: effectiveSource === 'repos' ? (effectiveAccount ?? undefined) : undefined,
        },
        opId,
      ),
    );
    if (path) await openRepo(path);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cloner un dépôt"
      icon={<Download size={18} />}
      width={720}
      className="clone-dialog"
      footer={
        <>
          <span className="footer-hint mono ellipsis" title={cloneUrl}>
            {cloneUrl}
          </span>
          <button type="button" className="btn ghost" onClick={onClose}>
            Annuler
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={!valid}
            onClick={() => void clone()}
          >
            <Download size={15} />
            Cloner
          </button>
        </>
      }
    >
      <div className="clone-top">
        <Segmented<Source>
          value={effectiveSource}
          onChange={setSource}
          options={[
            { value: 'repos', label: 'Mes dépôts' },
            { value: 'url', label: 'URL' },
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
              title="Recharger la liste"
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
          <Empty icon={<UserPlus size={30} />} title="Aucun compte configuré">
            <p>
              Ajoutez un compte GitHub, Azure DevOps ou GitLab pour retrouver vos dépôts ici, ou
              collez une URL.
            </p>
            <button
              type="button"
              className="btn primary"
              onClick={() => openDialog({ kind: 'accounts' })}
            >
              <UserPlus size={15} />
              Ajouter un compte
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
                placeholder="Rechercher un dépôt, une description, un langage…"
                spellCheck={false}
              />
              {repos && (
                <span className="faint search-count">
                  {filtered.length} / {repos.length}
                </span>
              )}
            </div>
            <div className="repo-list" role="listbox">
              {loading && !repos ? (
                <div className="list-placeholder">
                  <Spinner size={18} /> Chargement des dépôts…
                </div>
              ) : error ? (
                <div className="list-placeholder error-text">
                  <CircleAlert size={16} /> {error}
                </div>
              ) : filtered.length === 0 ? (
                <div className="list-placeholder faint">Aucun dépôt ne correspond.</div>
              ) : (
                <AnimatePresence initial={false}>
                  {filtered.map((r) => (
                    <motion.button
                      key={r.fullName}
                      type="button"
                      role="option"
                      aria-selected={selected?.fullName === r.fullName}
                      className={`repo-item${selected?.fullName === r.fullName ? ' selected' : ''}`}
                      layout="position"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.12 }}
                      onClick={() => {
                        setSelected(r);
                        setName(null);
                      }}
                      onDoubleClick={() => {
                        setSelected(r);
                        void clone(protocol === 'ssh' && r.sshUrl ? r.sshUrl : r.httpsUrl);
                      }}
                    >
                      <div className="repo-item-main">
                        <div className="repo-item-name">
                          <span className="faint">{r.owner}/</span>
                          <strong>{r.name}</strong>
                          {r.private && (
                            <span className="badge" title="Privé">
                              <Lock size={10} /> privé
                            </span>
                          )}
                          {r.fork && (
                            <span className="badge" title="Fork">
                              <GitFork size={10} /> fork
                            </span>
                          )}
                        </div>
                        {r.description && (
                          <div className="repo-item-desc ellipsis">{r.description}</div>
                        )}
                      </div>
                      <div className="repo-item-meta">
                        {r.language && (
                          <span className="lang">
                            <span
                              className="lang-dot"
                              style={{ background: langColor(r.language) }}
                            />
                            {r.language}
                          </span>
                        )}
                        {r.updatedAt && <span className="faint">{relativeTime(r.updatedAt)}</span>}
                      </div>
                    </motion.button>
                  ))}
                </AnimatePresence>
              )}
            </div>
          </div>
        )
      ) : (
        <Field
          label="URL du dépôt"
          help="HTTPS (https://hôte/propriétaire/dépôt.git) ou SSH (git@hôte:propriétaire/dépôt.git). Le compte correspondant à l’hôte est utilisé automatiquement."
        >
          <div className="input-icon">
            <Link2 size={15} />
            <input
              autoFocus
              className="input mono"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setName(null);
              }}
              spellCheck={false}
              placeholder="https://github.com/propriétaire/dépôt.git"
            />
          </div>
        </Field>
      )}

      <div className="clone-target">
        <Field label="Dossier parent">
          <FolderInput value={parent} onChange={setParent} title="Dossier où cloner" />
        </Field>
        <Field label="Nom du dossier">
          <input
            className="input mono"
            value={folder}
            onChange={(e) => setName(e.target.value)}
            spellCheck={false}
          />
        </Field>
        {effectiveSource === 'repos' && (
          <Field label="Protocole">
            <Segmented<Protocol>
              value={protocol}
              onChange={setProtocol}
              options={[
                { value: 'https', label: 'HTTPS', title: 'Authentification par jeton (trousseau)' },
                { value: 'ssh', label: 'SSH', title: 'Authentification par clé SSH' },
              ]}
            />
          </Field>
        )}
      </div>
    </Modal>
  );
}
