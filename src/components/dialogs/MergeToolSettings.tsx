import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { MergeToolInfo } from '../../lib/types';
import { useSettings } from '../../store/settings';
import { Select } from '../Select';

const NONE = '';
const CUSTOM = 'custom';

/** Nom affiché d'un outil personnalisé : le fichier du programme, sans extension. */
const programName = (path: string) =>
  path
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.(exe|cmd|bat|app)$/i, '') || path;

/**
 * Réglages › Git › Outil de fusion externe : WinMerge, Beyond Compare, Araxis Merge…
 * (trouvés sur ce poste, ou chemin à indiquer), ou tout autre outil avec ses arguments.
 */
export function MergeToolSettings() {
  const t = useT();
  const tool = useSettings((s) => s.mergeTool);
  const set = useSettings((s) => s.set);
  const [known, setKnown] = useState<MergeToolInfo[]>([]);

  useEffect(() => {
    void backend.mergeTools().then(setKnown, () => setKnown([]));
  }, []);

  const preset = known.find((k) => k.id === tool?.id);
  const choose = (id: string) => {
    // Aucun outil : retiré aussi côté moteur (un nouvel outil est approuvé à son premier
    // lancement, dans une confirmation du système).
    if (id === NONE) {
      void backend.setMergeTool(null).catch(() => undefined);
      return set({ mergeTool: null });
    }
    const k = known.find((x) => x.id === id);
    set({
      mergeTool: k
        ? { id, name: k.name, path: k.path ?? '', args: k.args }
        : { id: CUSTOM, name: '', path: '', args: '"$LOCAL" "$BASE" "$REMOTE" "$MERGED"' },
    });
  };
  const update = (patch: { path?: string; args?: string }) => {
    if (!tool) return;
    const next = { ...tool, ...patch };
    if (next.id === CUSTOM) next.name = programName(next.path);
    set({ mergeTool: next });
  };

  return (
    <>
      <div className="setting">
        <div>
          <div>{t('dialogs.settings.mergeTool')}</div>
          <div className="desc">{t('dialogs.settings.mergeToolDesc')}</div>
        </div>
        <Select
          className="settings-select"
          value={tool?.id ?? NONE}
          onChange={choose}
          aria-label={t('dialogs.settings.mergeTool')}
          options={[
            { value: NONE, label: t('dialogs.settings.mergeToolNone') },
            '-',
            ...known.map((k) => ({
              value: k.id,
              label: k.name,
              hint: k.path ? t('dialogs.settings.mergeToolFound') : undefined,
            })),
            '-',
            { value: CUSTOM, label: t('dialogs.settings.mergeToolCustom') },
          ]}
        />
      </div>
      {tool && (
        <div className="setting column merge-tool-fields">
          <label className="field">
            <span className="field-label">{t('dialogs.settings.mergeToolPath')}</span>
            <input
              className={`input mono${tool.path.trim() ? '' : ' invalid'}`}
              value={tool.path}
              spellCheck={false}
              placeholder={t('dialogs.settings.mergeToolPathPlaceholder')}
              onChange={(e) => update({ path: e.target.value })}
            />
            {!tool.path.trim() && (
              <span className="field-help">{t('dialogs.settings.mergeToolNotFound')}</span>
            )}
          </label>
          <label className="field">
            <span className="field-label">{t('dialogs.settings.mergeToolArgs')}</span>
            <div className="input-row">
              <input
                className="input mono"
                value={tool.args}
                spellCheck={false}
                onChange={(e) => update({ args: e.target.value })}
              />
              {preset && tool.args !== preset.args && (
                <button
                  type="button"
                  className="icon-btn small"
                  title={t('dialogs.settings.mergeToolReset')}
                  aria-label={t('dialogs.settings.mergeToolReset')}
                  onClick={() => update({ args: preset.args })}
                >
                  <RotateCcw size={14} />
                </button>
              )}
            </div>
            <span className="field-help">{t('dialogs.settings.mergeToolArgsHelp')}</span>
          </label>
        </div>
      )}
    </>
  );
}
