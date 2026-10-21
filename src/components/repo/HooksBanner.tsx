import { AnimatePresence, motion } from 'motion/react';
import { Webhook } from 'lucide-react';
import { useEffect } from 'react';
import { useT } from '../../i18n';
import { hooksActions, suggestedFolder, useHooks } from '../../store/hooks';

/**
 * Suggestion d'activer les hooks fournis par le dépôt (`.githooks/`, `.husky/`…), quand
 * aucun n'est lié ni copié : Activer (lien `core.hooksPath`), Plus tard, Ne plus demander.
 */
export function HooksBanner({ path }: { path: string }) {
  const t = useT();
  const info = useHooks((s) => s.infos[path]);
  const hidden = useHooks((s) => !!s.neverAsk[path] || !!s.later[path]);
  const folder = hidden ? null : suggestedFolder(info);

  useEffect(() => {
    void useHooks.getState().load(path);
  }, [path]);

  return (
    <AnimatePresence initial={false}>
      {folder && (
        <motion.div
          className="op-banner hooks-banner"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
        >
          <div className="op-banner-inner">
            <Webhook size={16} />
            <strong>{t('hooks.suggest', { folder: `${folder.path}/` })}</strong>
            <span className="muted" title={t('hooks.security')}>
              {t('hooks.suggestHint', { hooks: folder.hooks.join(', ') })}
            </span>
            <span className="grow" />
            <button
              type="button"
              className="btn small primary"
              onClick={() => void hooksActions.link(path, folder.path)}
            >
              {t('hooks.suggestLink')}
            </button>
            <button
              type="button"
              className="btn small"
              onClick={() => useHooks.getState().dismiss(path, false)}
            >
              {t('hooks.suggestLater')}
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => useHooks.getState().dismiss(path, true)}
            >
              {t('hooks.suggestNever')}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
