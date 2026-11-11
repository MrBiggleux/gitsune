import { CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { memo, useCallback, useLayoutEffect, useRef } from 'react';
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
  // Les puces lisent le résumé au clic seulement : une ref le leur donne, sans en faire une
  // prop qui changerait à chaque frappe.
  const latest = useRef(summary);
  useLayoutEffect(() => {
    latest.current = summary;
  });
  const apply = useCallback(
    (edit: (summary: string) => string) => onChange(edit(latest.current)),
    [onChange],
  );
  return (
    <div className="convention-bar">
      <ConventionChips
        types={types.join('\n')}
        scopes={scopes.join('\n')}
        type={header?.type ?? null}
        scope={header?.scope ?? null}
        breaking={header?.breaking ?? null}
        apply={apply}
      />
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

/**
 * Puces animées (types, portées, `!`). Astuce React : `memo` avec des props simples
 * (chaînes, booléens) qui ne changent que lorsque l'en-tête ou les suggestions changent ;
 * sinon, chaque frappe ferait mesurer toutes les puces à motion (`layout` lit la mise en page
 * avant et après le rendu, coûteux sans GPU).
 */
const ConventionChips = memo(function ConventionChips({
  types,
  scopes,
  type,
  scope,
  breaking,
  apply,
}: {
  /** Types proposés, un par ligne (une chaîne reste égale d'un rendu à l'autre). */
  types: string;
  scopes: string;
  /** En-tête saisi (`type(portée)!: description`), sinon null. */
  type: string | null;
  scope: string | null;
  breaking: boolean | null;
  apply: (edit: (summary: string) => string) => void;
}) {
  const t = useT();
  const header = type !== null;
  return (
    <div className="convention-chips">
      <AnimatePresence initial={false} mode="popLayout">
        {split(types).map((name) => (
          <motion.button
            key={`type-${name}`}
            layout
            type="button"
            className="convention-chip type"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            transition={{ duration: 0.12 }}
            onClick={() => apply((summary) => withType(summary, name))}
          >
            {name}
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
            onClick={() => apply((summary) => parseHeader(summary)?.description ?? summary)}
          >
            {type}
          </motion.button>
        )}
        {header && (
          <motion.button
            key="breaking"
            layout
            type="button"
            className={`convention-chip breaking${breaking ? ' active' : ''}`}
            title={t('repoSettings.convention.breaking')}
            aria-pressed={!!breaking}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => apply(toggleBreaking)}
          >
            !
          </motion.button>
        )}
        {split(scopes).map((name) => (
          <motion.button
            key={`scope-${name}`}
            layout
            type="button"
            className="convention-chip scope"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            transition={{ duration: 0.12 }}
            onClick={() => apply((summary) => withScope(summary, name))}
          >
            ({name})
          </motion.button>
        ))}
        {scope && (
          <motion.button
            key="scope-current"
            layout
            type="button"
            className="convention-chip scope active"
            title={t('repoSettings.convention.removeScope')}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => apply((summary) => withScope(summary, null))}
          >
            ({scope})
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
});

const split = (list: string) => (list ? list.split('\n') : []);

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
