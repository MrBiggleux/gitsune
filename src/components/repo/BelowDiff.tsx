import { FileDiff } from 'lucide-react';
import { useT } from '../../i18n';
import { useRepos } from '../../store/repos';
import { Empty } from '../ui';
import { DiffView } from './DiffView';

/**
 * Diff du panneau des détails placé en bas (comme Fork) : le fichier choisi dans la liste
 * d'à côté (`kind` : d'un commit ou des modifications en cours), le graphe restant au
 * centre ; sinon une invitation à en choisir un.
 */
export function BelowDiff({ path, kind }: { path: string; kind: 'commit' | 'workdir' }) {
  const t = useT();
  // Astuce React : le sélecteur rend la cible telle qu'elle est rangée dans le store, la
  // même référence tant que la vue ne change pas : pas de rendu à chaque rechargement.
  const target = useRepos((s) => {
    const view = s.repos[path]?.view;
    return view?.kind === 'diff' && view.target.kind === kind ? view.target : null;
  });
  return (
    <div className="details-below-diff">
      {target ? (
        <DiffView path={path} target={target} below />
      ) : (
        <Empty icon={<FileDiff size={32} />} title={t('repo.details.pickFile')} />
      )}
    </div>
  );
}
