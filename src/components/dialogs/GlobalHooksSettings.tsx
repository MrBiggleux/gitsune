import {
  Eye,
  FilePlus,
  FolderOpen,
  FolderPlus,
  FolderTree,
  Globe,
  Pencil,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { Suspense, useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { RUN_BY_GITSUNE } from '../../lib/hooks';
import type { GlobalHooksInfo } from '../../lib/types';
import { useHooks } from '../../store/hooks';
import { useSources } from '../../store/sources';
import { attempt, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { HookEditor } from '../LazyViews';
import { Select } from '../Select';
import { Spinner, Switch } from '../ui';

/**
 * Réglages → Hooks : dossier de hooks globaux de Gitsune, appliqués à tous les dépôts.
 * Un hook du même nom dans un dépôt le remplace ; chaque dépôt peut aussi en désactiver
 * un, ou ignorer tous les hooks globaux (paramètres du dépôt).
 */
export function GlobalHooksSettings() {
  const t = useT();
  const [info, setInfo] = useState<GlobalHooksInfo | null>(null);
  // Hook ouvert dans l'éditeur (`hook` nul : nouveau hook) ; `null` : la liste.
  const [editing, setEditing] = useState<{ hook: string | null } | null>(null);

  useEffect(() => {
    void backend.globalHooksInfo().then(setInfo, () => setInfo({ dir: null, hooks: [] }));
  }, []);

  // Après un changement : nouvel état, et relecture des dépôts déjà affichés.
  const apply = async (change: () => Promise<GlobalHooksInfo>) => {
    const next = await attempt(t('hooks.failed'), change);
    if (next) await refresh(next);
    return next;
  };
  const refresh = async (next: GlobalHooksInfo) => {
    setInfo(next);
    const { infos, load } = useHooks.getState();
    await Promise.all(Object.keys(infos).map((path) => load(path)));
  };

  const remove = (name: string) =>
    confirm({
      title: t('hooks.editor.deleteTitle', { name }),
      message: t('hooks.editor.deleteMessage'),
      confirm: t('hooks.editor.delete', { name }),
      danger: true,
      onConfirm: async () => {
        if (await apply(() => backend.deleteGlobalHook(name)))
          notify.info(t('hooks.editor.deleted'), name);
      },
    });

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

  // Fichiers d'une source partagée : en lecture seule (sa mise à jour les écraserait).
  const readOnly = !!info.source;

  if (editing && info.dir) {
    return (
      <div className="hooks-section">
        {/* Astuce React : `Suspense` affiche son `fallback` le temps de télécharger le
            composant chargé à la demande (ici CodeMirror). */}
        <Suspense
          fallback={
            <div className="details-loading">
              <Spinner />
            </div>
          }
        >
          <HookEditor
            hook={editing.hook}
            existing={info.hooks.map((h) => h.name)}
            readOnly={readOnly}
            onSaved={(next) => void refresh(next)}
            onClose={() => setEditing(null)}
          />
        </Suspense>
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
          <div className="hooks-list-head">
            <h3>{t('hooks.globalList')}</h3>
            {!readOnly && (
              <button
                type="button"
                className="btn small"
                onClick={() => setEditing({ hook: null })}
              >
                <FilePlus size={14} /> {t('hooks.editor.add')}
              </button>
            )}
          </div>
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
                  <button
                    type="button"
                    className="link-btn mono hook-name"
                    onClick={() => setEditing({ hook: hook.name })}
                  >
                    {hook.name}
                  </button>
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
                  <button
                    type="button"
                    className="icon-btn small"
                    title={t(readOnly ? 'hooks.editor.view' : 'hooks.editor.edit', {
                      name: hook.name,
                    })}
                    onClick={() => setEditing({ hook: hook.name })}
                  >
                    {readOnly ? <Eye size={13} /> : <Pencil size={13} />}
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      className="icon-btn small"
                      title={t('hooks.editor.delete', { name: hook.name })}
                      onClick={() => remove(hook.name)}
                    >
                      <Trash2 size={13} />
                    </button>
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
        <Select
          value={current ?? ''}
          onChange={(id) => onChange(id || null)}
          options={[
            { value: '', label: withHooks.length ? '—' : t('sources.hooksFromSourceNone') },
            ...withHooks.map((s) => ({
              value: s.id,
              label: `${s.name} (${s.content.hooks.join(', ')})`,
            })),
          ]}
        />
      </label>
      <p className="faint">{t('sources.hooksFromSourceHint')}</p>
    </div>
  );
}
