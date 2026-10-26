import { motion } from 'motion/react';
import { LibraryBig, Plus, X } from 'lucide-react';
import { useMemo } from 'react';
import { useT } from '../../i18n';
import {
  HOOK_TEMPLATES,
  type HookTemplate,
  type HookTemplateCategory,
} from '../../lib/hookTemplates';

const CATEGORIES: HookTemplateCategory[] = ['dotnet', 'messages', 'quality', 'push'];

/**
 * Bibliothèque de modèles de hooks, au-dessus de l'éditeur. Nouveau hook : tous les modèles
 * (choisir l'un fixe le nom du hook). Hook existant : ceux de ce hook, ajoutés au script.
 */
export function HookTemplatesPanel({
  hook,
  isNew,
  existing,
  onPick,
  onClose,
}: {
  hook: string;
  /** Nom du hook encore libre (nouveau hook). */
  isNew: boolean;
  /** Hooks déjà présents : un nouveau hook ne peut pas les remplacer. */
  existing: string[];
  onPick: (template: HookTemplate) => void;
  onClose: () => void;
}) {
  const t = useT();
  const groups = useMemo(
    () =>
      CATEGORIES.map((category) => ({
        category,
        items: HOOK_TEMPLATES.filter(
          (template) => template.category === category && (isNew || template.hook === hook),
        ),
      })).filter((group) => group.items.length > 0),
    [hook, isNew],
  );

  return (
    <motion.div
      className="hook-templates"
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.16 }}
    >
      <div className="hook-templates-head">
        <LibraryBig size={15} className="accent-icon" />
        <strong>{t('hooks.templates.title')}</strong>
        <span className="faint hook-templates-desc">
          {isNew ? t('hooks.templates.descNew') : t('hooks.templates.descExisting', { hook })}
        </span>
        <button
          type="button"
          className="icon-btn small"
          title={t('hooks.templates.close')}
          aria-label={t('hooks.templates.close')}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      {groups.length === 0 ? (
        <p className="faint">{t('hooks.templates.none', { hook })}</p>
      ) : (
        <div className="hook-templates-list">
          {groups.map(({ category, items }) => (
            <section key={category}>
              <h5>{t(`hooks.templates.categories.${category}`)}</h5>
              {items.map((template) => (
                <div key={template.id} className="hook-template">
                  <div className="grow">
                    <div className="hook-template-name">
                      {t(`hooks.templates.items.${template.id}.name`)}
                      <span className="badge mono">{template.hook}</span>
                    </div>
                    <div className="desc">{t(`hooks.templates.items.${template.id}.desc`)}</div>
                    {template.config && (
                      <div className="desc faint">
                        {t('hooks.templates.config')} <code>git config {template.config}</code>
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn small"
                    disabled={isNew && existing.includes(template.hook)}
                    title={
                      isNew && existing.includes(template.hook)
                        ? t('hooks.templates.exists', { hook: template.hook })
                        : undefined
                    }
                    onClick={() => onPick(template)}
                  >
                    <Plus size={13} /> {isNew ? t('hooks.templates.use') : t('hooks.templates.add')}
                  </button>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </motion.div>
  );
}
