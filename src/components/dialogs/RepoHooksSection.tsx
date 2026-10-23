import {
  Copy,
  FolderOpen,
  FolderTree,
  Globe,
  Link2,
  Link2Off,
  ShieldAlert,
  Trash2,
  TriangleAlert,
  Webhook,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { HookFolder } from '../../lib/types';
import { RUN_BY_GITSUNE } from '../../lib/hooks';
import { hooksActions, useHooks } from '../../store/hooks';
import { Spinner, Switch } from '../ui';

/**
 * Paramètres du dépôt : hooks actifs, dossiers de hooks fournis par le dépôt ou choisis
 * ailleurs, à lier (`core.hooksPath`) ou à copier dans `.git/hooks`.
 */
export function RepoHooksSection({ path }: { path: string }) {
  const t = useT();
  const info = useHooks((s) => s.infos[path]);
  const [external, setExternal] = useState<string | null>(null);

  useEffect(() => {
    void useHooks.getState().load(path);
  }, [path]);

  if (!info) {
    return (
      <div className="details-loading">
        <Spinner />
      </div>
    );
  }

  const linked = info.hooksPath;
  const pickExternal = async () => {
    const folder = await backend.pickFolder(t('hooks.pickTitle'));
    if (folder) setExternal(folder);
  };

  return (
    <div className="hooks-section">
      <p className="faint">{t('hooks.intro')}</p>

      <h3>{t('hooks.active')}</h3>
      <div className="hooks-mode">
        <Webhook size={15} />
        <span className="grow">
          {linked
            ? t('hooks.modeLinked', { folder: linked })
            : info.installed.some((h) => h.source !== 'global')
              ? t('hooks.modeCopied')
              : t('hooks.modeNone')}
        </span>
        {linked && (
          <button
            type="button"
            className="btn small ghost"
            onClick={() => hooksActions.unset(path)}
          >
            <Link2Off size={14} /> {t('hooks.unset')}
          </button>
        )}
      </div>
      {info.globalDir && (
        <div className="hooks-mode">
          <Globe size={15} />
          <span className="grow">
            {t('hooks.useGlobal')}
            <span className="faint hooks-global-dir mono" title={info.globalDir}>
              {info.globalDir}
            </span>
          </span>
          <Switch
            label={t('hooks.useGlobal')}
            on={info.useGlobal}
            onChange={(on) => void hooksActions.setUseGlobal(path, on)}
          />
        </div>
      )}
      {info.installed.length > 0 && <p className="faint hooks-hint">{t('hooks.toggleHint')}</p>}
      {info.installed.length > 0 && (
        <ul className="hooks-list">
          {info.installed.map((hook) => (
            <li key={hook.name} title={hook.path} className={hook.enabled ? undefined : 'disabled'}>
              <Switch
                label={t(hook.enabled ? 'hooks.disable' : 'hooks.enable', { name: hook.name })}
                on={hook.enabled}
                onChange={(on) => void hooksActions.setEnabled(path, hook.name, on)}
              />
              <span className="mono">{hook.name}</span>
              {hook.source === 'global' && (
                <span className="badge accent" title={t('hooks.globalHint')}>
                  {t('hooks.globalBadge')}
                </span>
              )}
              {hook.overridesGlobal && (
                <span className="badge" title={t('hooks.overridesHint')}>
                  {t('hooks.overridesBadge')}
                </span>
              )}
              {!hook.enabled && <span className="badge">{t('hooks.disabledBadge')}</span>}
              {!RUN_BY_GITSUNE.has(hook.name) && (
                <span className="badge" title={t('hooks.unusedHint')}>
                  {t('hooks.unusedBadge')}
                </span>
              )}
              {!hook.executable && (
                <span className="badge warn" title={t('hooks.notExecutableHint')}>
                  <TriangleAlert size={11} /> {t('hooks.notExecutable')}
                </span>
              )}
              <span className="grow" />
              {hook.source === 'git-dir' && (
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('hooks.remove')}
                  onClick={() => hooksActions.remove(path, hook.name)}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <h3>{t('hooks.provided')}</h3>
      {info.candidates.length === 0 ? (
        <p className="faint">{t('hooks.providedNone')}</p>
      ) : (
        info.candidates.map((folder) => (
          <FolderCard
            key={folder.path}
            path={path}
            folder={folder}
            active={linked === folder.path}
          />
        ))
      )}

      <h3>{t('hooks.external')}</h3>
      <p className="faint">{t('hooks.externalHint')}</p>
      {external && (
        <FolderCard
          path={path}
          folder={{ path: external, hooks: [] }}
          active={linked === external}
        />
      )}
      <button type="button" className="btn small" onClick={() => void pickExternal()}>
        <FolderOpen size={14} /> {t('hooks.pick')}
      </button>

      <p className="hooks-security">
        <ShieldAlert size={14} />
        {t('hooks.security')}
      </p>
    </div>
  );
}

/** Dossier de hooks : chemin, hooks qu'il contient, « Lier » et « Copier ». */
function FolderCard({
  path,
  folder,
  active,
}: {
  path: string;
  folder: HookFolder;
  active: boolean;
}) {
  const t = useT();
  return (
    <div className={`hooks-folder${active ? ' active' : ''}`}>
      <div className="hooks-folder-head">
        <FolderTree size={14} />
        <span className="mono grow ellipsis" title={folder.path}>
          {folder.path}
        </span>
        {active && <span className="badge ok">{t('hooks.current')}</span>}
      </div>
      {folder.hooks.length > 0 && (
        <div className="hooks-chips">
          {folder.hooks.map((hook) => (
            <span key={hook} className="hooks-chip mono">
              {hook}
            </span>
          ))}
        </div>
      )}
      <div className="hooks-folder-actions">
        <button
          type="button"
          className="btn small primary"
          disabled={active}
          title={t('hooks.linkHint')}
          onClick={() => void hooksActions.link(path, folder.path)}
        >
          <Link2 size={14} /> {t('hooks.link')}
        </button>
        <button
          type="button"
          className="btn small"
          title={t('hooks.copyHint')}
          onClick={() => void hooksActions.copy(path, folder.path)}
        >
          <Copy size={14} /> {t('hooks.copy')}
        </button>
      </div>
    </div>
  );
}
