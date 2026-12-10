import { Boxes, Globe, Pencil, Plus, Star, StarOff, Trash2 } from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { mainRemote } from '../../lib/mainRemote';
import { setPrimaryRemote } from '../../lib/primaryRemote';
import type { RemoteInfo, SubmoduleInfo } from '../../lib/types';
import { accountsForHost, providerName, remoteTarget, useAccounts } from '../../store/accounts';
import { useRepos } from '../../store/repos';
import { useSubmodules } from '../../store/submodules';
import { attempt } from '../../store/toasts';
import { confirm, useUi } from '../../store/ui';
import { AccountPicker, useChosenAccount } from './AccountPicker';

/**
 * Paramètres du dépôt : remotes, leurs URL et le compte utilisé pour chacun ; puis les
 * sous-modules, avec le compte qui sert à les récupérer.
 */
export function RepoRemotesSection({ path }: { path: string }) {
  const t = useT();
  const remotes = useRepos((s) => s.repos[path]?.info?.remotes ?? null);
  const submodules = useSubmodules((s) => s.lists[path]);
  useEffect(() => {
    void useSubmodules.getState().load(path);
  }, [path]);
  return (
    <div className="repo-remotes-section">
      <p className="faint">{t('dialogs.remote.listDesc')}</p>
      <div className="repo-remotes">
        {remotes?.length === 0 && <div className="faint">{t('dialogs.remote.none')}</div>}
        {remotes?.map((remote) => (
          <RemoteCard
            key={remote.name}
            path={path}
            remote={remote}
            main={remotes.length > 1 && mainRemote(remotes)?.name === remote.name}
          />
        ))}
      </div>
      {submodules && submodules.length > 0 && (
        <>
          <h4 className="repo-remotes-subtitle">{t('dialogs.remote.submodulesTitle')}</h4>
          <p className="faint">{t('dialogs.remote.submodulesDesc')}</p>
          <div className="repo-remotes">
            {submodules.map((sub) => (
              <SubmoduleCard key={sub.name} path={path} sub={sub} />
            ))}
          </div>
        </>
      )}
      <div className="repo-remotes-actions">
        <button
          type="button"
          className="btn small"
          onClick={() => useUi.getState().open({ kind: 'remote', path })}
        >
          <Plus size={14} /> {t('dialogs.remote.addButton')}
        </button>
        <button
          type="button"
          className="btn small ghost"
          onClick={() => useUi.getState().open({ kind: 'accounts' })}
        >
          {t('dialogs.remote.manageAccounts')}
        </button>
      </div>
    </div>
  );
}

/** Un remote ; `main` : remote principal (marqué s'il y a plusieurs remotes). */
function RemoteCard({ path, remote, main }: { path: string; remote: RemoteInfo; main: boolean }) {
  const t = useT();
  const target = remoteTarget(remote.url, remote.hosted);
  const chosen = useChosenAccount(path, target.host, remote.name);
  const remove = () =>
    confirm({
      title: t('repo.menus.removeRemoteTitle', { name: remote.name }),
      message: t('repo.menus.removeRemoteMessage'),
      confirm: t('common.delete'),
      danger: true,
      onConfirm: async () => {
        const removed = await attempt(t('repo.menus.removeRemote'), async () => {
          await backend.removeRemote(path, remote.name);
          return true;
        });
        if (removed) useAccounts.getState().moveRemoteAccount(path, remote.name, null);
        await useRepos.getState().refresh(path);
      },
    });
  return (
    <div className="repo-remote">
      <div className="repo-remote-head">
        <Globe size={14} />
        <strong>{remote.name}</strong>
        {remote.hosted && (
          <span className="badge">
            {providerName(remote.hosted.provider)} · {remote.hosted.owner}/{remote.hosted.name}
          </span>
        )}
        {main && (
          <span className="badge primary-remote-badge" title={t('repo.primaryRemote.title')}>
            <Star size={10} /> {t('repo.primaryRemote.badge')}
          </span>
        )}
        <span className="grow" />
        {remote.hosted && (
          <button
            type="button"
            className="icon-btn small"
            title={t(remote.primary ? 'repo.primaryRemote.clear' : 'repo.primaryRemote.make')}
            onClick={() => void setPrimaryRemote(path, remote.primary ? null : remote.name)}
          >
            {remote.primary ? <StarOff size={14} /> : <Star size={14} />}
          </button>
        )}
        <button
          type="button"
          className="icon-btn small"
          title={t('dialogs.remote.edit')}
          onClick={() => useUi.getState().open({ kind: 'remote', path, name: remote.name })}
        >
          <Pencil size={14} />
        </button>
        <button
          type="button"
          className="icon-btn small"
          title={t('repo.menus.removeRemote')}
          onClick={remove}
        >
          <Trash2 size={14} />
        </button>
      </div>
      <div className="repo-remote-url mono" title={remote.url}>
        {remote.url}
      </div>
      {remote.pushUrl && (
        <div className="repo-remote-url mono" title={remote.pushUrl}>
          <span className="faint">{t('dialogs.remote.pushLabel')} · </span>
          {remote.pushUrl}
        </div>
      )}
      {target.host ? (
        <label className="repo-remote-account">
          <span>{t('dialogs.remote.account')}</span>
          <AccountPicker
            target={target}
            value={chosen}
            onChange={(id) =>
              useAccounts.getState().setRemoteAccount(path, remote.name, target.host!, id || null)
            }
          />
        </label>
      ) : (
        <div className="faint">{t('dialogs.remote.accountLocal')}</div>
      )}
    </div>
  );
}

/** Un sous-module : chemin, URL et compte utilisé pour le récupérer. */
function SubmoduleCard({ path, sub }: { path: string; sub: SubmoduleInfo }) {
  const t = useT();
  const target = remoteTarget(sub.url ?? '', null);
  const chosen = useAccounts((s) => {
    const own = s.submoduleAccounts[path]?.[sub.name];
    return own && accountsForHost(s.accounts, target.host).some((a) => a.id === own) ? own : '';
  });
  return (
    <div className="repo-remote">
      <div className="repo-remote-head">
        <Boxes size={14} />
        <strong>{sub.path}</strong>
      </div>
      <div className="repo-remote-url mono" title={sub.url ?? undefined}>
        {sub.url ?? t('submodules.noUrl')}
      </div>
      {sub.url && target.host ? (
        <label className="repo-remote-account">
          <span>{t('dialogs.remote.account')}</span>
          <AccountPicker
            target={target}
            value={chosen}
            onChange={(id) =>
              useAccounts.getState().setSubmoduleAccount(path, sub.name, id || null)
            }
          />
        </label>
      ) : (
        <div className="faint">{t('dialogs.remote.submoduleLocal')}</div>
      )}
    </div>
  );
}
