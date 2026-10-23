import { CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { memo } from 'react';
import { useT } from '../../i18n';
import {
  parseHeader,
  toggleBreaking,
  typeSuggestions,
  withScope,
  withType,
  type ConventionIssue,
  type ConventionRules,
} from '../../lib/commitConvention';

/**
 * Aide à la convention des messages (paramètres du dépôt › Messages), sous le résumé :
 * types proposés (filtrés pendant la saisie ; Tab prend le premier), portées, marque de
 * changement incompatible (`!`), et un conseil discret. Ne bloque rien, sauf si le dépôt
 * le demande (le bouton de commit est alors désactivé, voir WorkingTree).
 */
export const ConventionBar = memo(function ConventionBar({
  summary,
  rules,
  issue,
  blocking,
  onChange,
}: {
  summary: string;
  rules: ConventionRules;
  issue: ConventionIssue | null;
  blocking: boolean;
  onChange: (summary: string) => void;
}) {
  const t = useT();
  const header = parseHeader(summary);
  const types = header ? [] : typeSuggestions(summary, rules.types);
  const scopes = header && header.scope === null ? rules.scopes : [];
  const hint = issueText(t, issue);
  return (
    <div className="convention-bar">
      <div className="convention-chips">
        <AnimatePresence initial={false} mode="popLayout">
          {types.map((type) => (
            <motion.button
              key={`type-${type}`}
              layout
              type="button"
              className="convention-chip type"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: 0.12 }}
              onClick={() => onChange(withType(summary, type))}
            >
              {type}
            </motion.button>
          ))}
          {header && (
            <motion.button
              key="type-current"
              layout
              type="button"
              className="convention-chip type active"
              title={t('repoSettings.convention.changeType')}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => onChange(header.description)}
            >
              {header.type}
            </motion.button>
          )}
          {header && (
            <motion.button
              key="breaking"
              layout
              type="button"
              className={`convention-chip breaking${header.breaking ? ' active' : ''}`}
              title={t('repoSettings.convention.breaking')}
              aria-pressed={header.breaking}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => onChange(toggleBreaking(summary))}
            >
              !
            </motion.button>
          )}
          {scopes.map((scope) => (
            <motion.button
              key={`scope-${scope}`}
              layout
              type="button"
              className="convention-chip scope"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: 0.12 }}
              onClick={() => onChange(withScope(summary, scope))}
            >
              ({scope})
            </motion.button>
          ))}
          {header?.scope && (
            <motion.button
              key="scope-current"
              layout
              type="button"
              className="convention-chip scope active"
              title={t('repoSettings.convention.removeScope')}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => onChange(withScope(summary, null))}
            >
              ({header.scope})
            </motion.button>
          )}
        </AnimatePresence>
      </div>
      {summary.trim() && (
        <span
          className={`convention-hint${issue ? (blocking ? ' blocking' : ' warn') : ' ok'}`}
          title={hint}
        >
          {issue ? (
            blocking ? (
              <TriangleAlert size={12} />
            ) : (
              <Info size={12} />
            )
          ) : (
            <CircleCheck size={12} />
          )}
          <span className="ellipsis">{hint}</span>
        </span>
      )}
    </div>
  );
});

function issueText(t: ReturnType<typeof useT>, issue: ConventionIssue | null) {
  if (!issue) return t('repoSettings.convention.ok');
  switch (issue.kind) {
    case 'format':
      return t('repoSettings.convention.format');
    case 'type':
      return t('repoSettings.convention.type', { type: issue.type });
    case 'scope':
      return t('repoSettings.convention.scope', { scope: issue.scope });
    case 'emptyScope':
      return t('repoSettings.convention.emptyScope');
    case 'description':
      return t('repoSettings.convention.description');
  }
}
