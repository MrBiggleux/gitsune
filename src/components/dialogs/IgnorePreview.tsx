import { Folder } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../i18n';
import { backend } from '../../lib/backend';
import type { IgnorePreview } from '../../lib/types';
import { FileIcon } from '../repo/FileList';
import { Spinner } from '../ui';

/** Au-delà, la liste s'arrête (les compteurs restent exacts). */
const SHOWN = 400;

/** Des règles effectives (hors lignes vides et commentaires) ? */
export const hasRules = (rules: string) =>
  rules.split(/\r?\n/).some((line) => line.trim() && !line.trim().startsWith('#'));

/**
 * Aperçu de ce que des règles ignoreraient dans le dépôt, recalculé peu après la frappe.
 * Astuce React : le délai (debounce) vit dans l'effet ; sa fonction de nettoyage annule la
 * minuterie et ignore une réponse arrivée après un changement de règles.
 */
export function useIgnorePreview(path: string, rules: string) {
  const [result, setResult] = useState<{ rules: string; preview: IgnorePreview } | null>(null);
  const active = hasRules(rules);

  useEffect(() => {
    if (!active) return;
    let alive = true;
    const timer = setTimeout(() => {
      backend
        .ignorePreview(path, rules)
        .then((preview) => alive && setResult({ rules, preview }))
        .catch(
          () =>
            alive &&
            setResult({ rules, preview: { entries: [], total: 0, tracked: 0, truncated: false } }),
        );
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [path, rules, active]);

  return {
    preview: active ? (result?.preview ?? null) : null,
    loading: active && result?.rules !== rules,
    active,
  };
}

/** Liste des éléments ignorés (dossiers entiers, puis fichiers). */
export function IgnorePreviewList({
  preview,
  loading,
  active,
}: ReturnType<typeof useIgnorePreview>) {
  const t = useT();
  return (
    <div className="ignore-preview">
      <div className="ignore-preview-head">
        <span>{t('gitignore.preview.title')}</span>
        {preview && active && (
          <span className="faint">
            {t('gitignore.preview.count', { count: preview.total })}
            {preview.tracked > 0 &&
              ` · ${t('gitignore.preview.trackedCount', { count: preview.tracked })}`}
          </span>
        )}
        <span className="grow" />
        {loading && <Spinner size={12} />}
      </div>
      <div className={`ignore-preview-list${loading ? ' stale' : ''}`}>
        {!active ? (
          <div className="ignore-preview-empty">{t('gitignore.preview.noRules')}</div>
        ) : !preview ? (
          <div className="ignore-preview-empty">{t('gitignore.preview.loading')}</div>
        ) : preview.total === 0 ? (
          <div className="ignore-preview-empty">{t('gitignore.preview.empty')}</div>
        ) : (
          <>
            {preview.entries.slice(0, SHOWN).map((entry) => (
              <div key={entry.path} className="ignore-entry" title={entry.path}>
                {entry.isDir ? (
                  <Folder size={14} className="tree-folder" />
                ) : (
                  <FileIcon path={entry.path} />
                )}
                <span className="ignore-entry-path mono">{entry.path}</span>
                {entry.isDir && entry.files > 1 && (
                  <span className="faint">
                    {t('gitignore.preview.files', { count: entry.files })}
                  </span>
                )}
                {entry.tracked && (
                  <span className="badge warn" title={t('gitignore.preview.trackedHint')}>
                    {t('gitignore.preview.tracked')}
                  </span>
                )}
              </div>
            ))}
            {(preview.truncated || preview.entries.length > SHOWN) && (
              <div className="ignore-preview-empty">
                {t('gitignore.preview.truncated', {
                  count: Math.min(SHOWN, preview.entries.length),
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
