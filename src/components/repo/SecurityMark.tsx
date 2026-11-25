import { ShieldAlert } from 'lucide-react';
import { memo } from 'react';
import { useT } from '../../i18n';
import type { Problem } from '../../lib/security';
import { useRepos } from '../../store/repos';
import { useSecurity } from '../../store/security';

/**
 * Marqueur de sécurité d'une ligne de diff : la sévérité la plus grave en couleur, les
 * problèmes de la ligne en infobulle ; un clic ouvre la vue Sécurité sur le premier.
 * Astuce React : `memo` ; la liste de la ligne vient d'une Map stable (même tableau tant que
 * les alertes ne changent pas), la ligne ne se redessine donc pas au défilement.
 */
export const SecurityMark = memo(function SecurityMark({
  path,
  problems,
}: {
  path: string;
  problems: Problem[];
}) {
  const t = useT();
  const first = problems[0];
  const title = [
    ...problems.map((p) => `${t(`security.severity.${p.severity}`)} · ${p.title}`),
    t('security.marks.open'),
  ].join('\n');
  return (
    <button
      type="button"
      className={`diff-security sev-${first.severity}`}
      title={title}
      aria-label={t('security.marks.label', { count: problems.length })}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={() => {
        useSecurity
          .getState()
          .focus(path, first.key.startsWith('sarif:') ? 'sarif' : 'code', first.key);
        useRepos.getState().setView(path, { kind: 'security' });
      }}
    >
      <ShieldAlert size={11} />
    </button>
  );
});
