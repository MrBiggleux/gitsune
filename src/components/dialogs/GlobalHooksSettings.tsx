import { FolderOpen, FolderPlus, FolderTree, Globe, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { RUN_BY_GITSUNE } from '../../lib/hooks';
import type { GlobalHooksInfo } from '../../lib/types';
import { useHooks } from '../../store/hooks';
import { useSources } from '../../store/sources';
import { attempt } from '../../store/toasts';
import { Spinner, Switch } from '../ui';

/**
 * Réglages → Hooks : dossier de hooks globaux de Gitsune, appliqués à tous les dépôts.
 * Un hook du même nom dans un dépôt le remplace ; chaque dépôt peut aussi en désactiver
 * un, ou ignorer tous les hooks globaux (paramètres du dépôt).
 */
export function GlobalHooksSettings() {
  const t = useT();
  const [info, setInfo] = useState<GlobalHooksInfo | null>(null);

  useEffect(() => {
    void backend.globalHooksInfo().then(setInfo, () => setInfo({ dir: null, hooks: [] }));
  }, []);

  // Après un changement : nouvel état, et relecture des dépôts déjà affichés.
  const apply = async (change: () => Promise<GlobalHooksInfo>) => {
    const next = await attempt(t('hooks.failed'), change);
    if (!next) return;
    setInfo(next);
    const { infos, load } = useHooks.getState();
    await Promise.all(Object.keys(infos).map((path) => load(path)));
  };

  const pick = async () => {
    const dir = await backend.pickFolder(t('hooks.globalPick'));
    if (dir) await apply(() => backend.setGlobalHooksDir(dir));
  };

  if (!info) {
    return (
      <div className="details-loading">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="hooks-section">
      <p className="faint">{t('hooks.globalIntro')}</p>
      <div className="hooks-mode">
        <Globe size={15} />
        <span className="grow mono ellipsis" title={info.dir ?? undefined}>
          {info.dir ?? t('hooks.globalNone')}
        </span>
        {info.dir && (
          <>
            <button
              type="button"
              className="icon-btn small"
              title={t('hooks.globalOpen')}
              onClick={() => void backend.openPath(info.dir!)}
            >
              <FolderOpen size={14} />
            </button>
            <button
              type="button"
              className="icon-btn small"
              title={t('hooks.globalClear')}
              onClick={() => void apply(() => backend.setGlobalHooksDir(null))}
            >
              <X size={14} />
            </button>
          </>
        )}
      </div>
      <SourceHooksPicker
        current={info.source ?? null}
        onChange={(id) => void apply(() => backend.useSourceHooks(id))}
      />
      <div className="row-gap hooks-global-actions">
        <button type="button" className="btn small" onClick={() => void pick()}>
          <FolderOpen size={14} /> {t('hooks.globalPick')}
        </button>
        {!info.dir && (
          <button
            type="button"
            className="btn small ghost"
            onClick={() => void apply(() => backend.defaultGlobalHooksDir())}
          >
            <FolderPlus size={14} /> {t('hooks.globalCreate')}
          </button>
        )}
      </div>

      {info.dir && (
        <>
          <h3>{t('hooks.globalList')}</h3>
          {info.hooks.length === 0 ? (
            <p className="faint">{t('hooks.globalEmpty')}</p>
          ) : (
            <ul className="hooks-list">
              {info.hooks.map((hook) => (
                <li
                  key={hook.name}
                  title={hook.path}
                  className={hook.enabled ? undefined : 'disabled'}
                >
                  <Switch
                    label={t(hook.enabled ? 'hooks.disable' : 'hooks.enable', {
                      name: hook.name,
                    })}
                    on={hook.enabled}
                    onChange={(on) => void apply(() => backend.setGlobalHookEnabled(hook.name, on))}
                  />
                  <span className="mono">{hook.name}</span>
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
                </li>
              ))}
            </ul>
          )}
          <p className="faint hooks-hint">{t('hooks.globalCliNote')}</p>
        </>
      )}
    </div>
  );
}

/**
 * Hooks globaux fournis par une source partagée : le dossier global pointe vers sa copie
 * locale, mise à jour avec la source (aucune copie).
 */
function SourceHooksPicker({
  current,
  onChange,
}: {
  current: string | null;
  onChange: (id: string | null) => void;
}) {
  const t = useT();
  const info = useSources((s) => s.info);
  useEffect(() => {
    void useSources.getState().load();
  }, []);
  const withHooks = info?.sources.filter((s) => s.content.hooks.length > 0) ?? [];
  if (!withHooks.length && !current) return null;
  return (
    <div className="hooks-source">
      <label className="hooks-source-row">
        <FolderTree size={15} />
        <span className="grow">{t('sources.hooksFromSource')}</span>
        <select
          className="select"
          value={current ?? ''}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="">{withHooks.length ? '—' : t('sources.hooksFromSourceNone')}</option>
          {withHooks.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.content.hooks.join(', ')})
            </option>
          ))}
        </select>
      </label>
      <p className="faint">{t('sources.hooksFromSourceHint')}</p>
    </div>
  );
}
