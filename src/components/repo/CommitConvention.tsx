import { CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { memo, type Dispatch, type SetStateAction } from 'react';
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

/** Aucune portée proposée (constante : garde le `memo` des pastilles efficace). */
const NO_SCOPES: string[] = [];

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
  /** Le `setState` du résumé : les pastilles lui passent une fonction du texte courant. */
  onChange: Dispatch<SetStateAction<string>>;
}) {
  const t = useT();
  const header = parseHeader(summary);
  const hint = issueText(t, issue);
  return (
    <div className="convention-bar">
      <ConventionChips
        types={header ? '' : typeSuggestions(summary, rules.types).join(' ')}
        type={header?.type ?? null}
        breaking={!!header?.breaking}
        scope={header ? header.scope : null}
        scopes={header && header.scope === null ? rules.scopes : NO_SCOPES}
        onChange={onChange}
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
 * Pastilles de la convention, animées (`layout` de motion : elles glissent quand la liste
 * change). Astuce React : elles ne reçoivent que des valeurs simples (texte, booléens) et le
 * `setState` du résumé, toujours le même ; `memo` saute donc leur rendu tant que la liste ne
 * change pas. Sans cela, chaque frappe re-rendait les pastilles et motion mesurait leur
 * position (lecture de la mise en page forcée, puis animation) : sensible sans carte
 * graphique (machine virtuelle, bureau à distance).
 */
const ConventionChips = memo(function ConventionChips({
  types,
  type,
  breaking,
  scope,
  scopes,
  onChange,
}: {
  /** Types proposés, séparés par des espaces (une chaîne : comparée par valeur). */
  types: string;
  /** En-tête reconnu : son type, sinon `null`. */
  type: string | null;
  breaking: boolean;
  /** Portée de l'en-tête (`null` : aucune). */
  scope: string | null;
  /** Portées proposées (celles des règles, ou aucune). */
  scopes: string[];
  onChange: Dispatch<SetStateAction<string>>;
}) {
  const t = useT();
  return (
    <div className="convention-chips">
      <AnimatePresence initial={false} mode="popLayout">
        {types &&
          types.split(' ').map((suggested) => (
            <motion.button
              key={`type-${suggested}`}
              layout
              type="button"
              className="convention-chip type"
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: 0.12 }}
              onClick={() => onChange((summary) => withType(summary, suggested))}
            >
              {suggested}
            </motion.button>
          ))}
        {type !== null && (
          <motion.button
            key="type-current"
            layout
            type="button"
            className="convention-chip type active"
            title={t('repoSettings.convention.changeType')}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => onChange((summary) => parseHeader(summary)?.description ?? summary)}
          >
            {type}
          </motion.button>
        )}
        {type !== null && (
          <motion.button
            key="breaking"
            layout
            type="button"
            className={`convention-chip breaking${breaking ? ' active' : ''}`}
            title={t('repoSettings.convention.breaking')}
            aria-pressed={breaking}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => onChange(toggleBreaking)}
          >
            !
          </motion.button>
        )}
        {scopes.map((proposed) => (
          <motion.button
            key={`scope-${proposed}`}
            layout
            type="button"
            className="convention-chip scope"
            initial={{ opacity: 0, scale: 0.85 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.85 }}
            transition={{ duration: 0.12 }}
            onClick={() => onChange((summary) => withScope(summary, proposed))}
          >
            ({proposed})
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
            onClick={() => onChange((summary) => withScope(summary, null))}
          >
            ({scope})
          </motion.button>
        )}
      </AnimatePresence>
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
