import {
  Eye,
  FilePlus,
  FolderOpen,
  FolderPlus,
  Globe,
  Pencil,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { openInSystem } from '../../lib/open';
import { Suspense, useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import { RUN_BY_GITSUNE } from '../../lib/hooks';
import type { GlobalHooksInfo } from '../../lib/types';
import { useHooks } from '../../store/hooks';
import { attempt, notify } from '../../store/toasts';
import { confirm } from '../../store/ui';
import { HookEditor } from '../LazyViews';
import { Spinner, Switch } from '../ui';
import { PlaceTabs, RepoPlace } from './SourcePlaces';
import { SourcesSettings, type SkillPlace } from './SourcesSettings';

/** Onglet affiché (gardé pendant la session quand on revient aux réglages). */
let lastPlace: SkillPlace = 'global';

/**
 * Réglages → Hooks, en deux onglets (comme Réglages › Skills) :
 * - « Globaux » : dossier de hooks globaux de Gitsune, appliqués à tous les dépôts. Un hook
 *   du même nom dans un dépôt le remplace ; chaque dépôt peut aussi en désactiver un, ou
 *   ignorer tous les hooks globaux (paramètres du dépôt) ;
 * - « Spécifiques » : hooks des sources posés dans des dépôts choisis (vue Déploiements, ou
 *   page « Assistants IA » d'un dépôt), liés (`core.hooksPath`) ou copiés dans `.githooks/`.
 * `place` : onglet à ouvrir (sinon celui de la dernière visite).
 */
export function GlobalHooksSettings({ place: initial }: { place?: SkillPlace }) {
  const t = useT();
  const [info, setInfo] = useState<GlobalHooksInfo | null>(null);
  const [place, setPlaceState] = useState<SkillPlace>(() => {
    if (initial) lastPlace = initial;
    return lastPlace;
  });
  const setPlace = (next: SkillPlace) => {
    lastPlace = next;
    setPlaceState(next);
  };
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

  if (place === 'repo') {
    return (
      <div className="hooks-section skills-section">
        <PlaceTabs use="hooks" value={place} onChange={setPlace} />
        <RepoPlace use="hooks" />
        <SourcesSettings
          use="hooks"
          place="repo"
          global={info}
          onGlobal={(next) => void refresh(next)}
        />
      </div>
    );
  }

  return (
    <div className="hooks-section skills-section">
      <PlaceTabs use="hooks" value={place} onChange={setPlace} />
      {/* Sources partagées qui fournissent des hooks (dépôt dédié ou commun) : l'une
          d'elles peut servir de hooks globaux. */}
      <SourcesSettings
        use="hooks"
        place="global"
        global={info}
        onGlobal={(next) => void refresh(next)}
      />
      <div className="hooks-list-head hooks-global-head">
        <h3>
          <Globe size={15} /> {t('hooks.globalTitle')}
        </h3>
      </div>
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
              onClick={() => void openInSystem(info.dir!)}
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
