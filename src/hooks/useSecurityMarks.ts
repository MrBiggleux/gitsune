import { useMemo } from 'react';
import {
  fromCodeScanning,
  fromSarif,
  marksOf,
  openPullOf,
  referenceOf,
  type Problem,
} from '../lib/security';
import { useRepos } from '../store/repos';
import { codeKey, useSecurity } from '../store/security';

const NO_MARKS: ReadonlyMap<number, Problem[]> = new Map();

/**
 * Marqueurs de sécurité d'un fichier dans un diff : alertes code scanning déjà lues pour la
 * portée choisie dans la vue Sécurité (branche, PR ou branche par défaut) et résultats du
 * rapport SARIF ouvert, par numéro de ligne (version nouvelle du fichier). Aucune requête :
 * rien n'est marqué tant que la vue Sécurité n'a rien chargé.
 *
 * Astuce React : des sélecteurs étroits (une liste, un rapport) ; le diff n'est redessiné que
 * si ces données-là changent, pas à chaque mise à jour du store.
 */
export function useSecurityMarks(path: string, file: string | null) {
  const branch = useRepos((s) => s.repos[path]?.info?.head.branch ?? null);
  const prs = useRepos((s) => s.repos[path]?.prs?.items);
  const scope = useSecurity((s) => s.repos[path]?.scope ?? 'branch');
  const pull = openPullOf(prs, branch);
  const reference = referenceOf(
    scope === 'pr' && !pull ? 'branch' : scope,
    branch,
    pull?.number ?? null,
  );
  const code = useSecurity((s) => s.repos[path]?.code[codeKey(reference)]?.data);
  const report = useSecurity((s) => s.repos[path]?.sarif?.report);
  return useMemo(() => {
    if (!file || (!code && !report)) return NO_MARKS;
    const problems = [
      ...(code?.items.map((a) => fromCodeScanning(a)) ?? []),
      ...(report ? fromSarif(report) : []),
    ];
    return marksOf(problems, file, path);
  }, [code, report, file, path]);
}
