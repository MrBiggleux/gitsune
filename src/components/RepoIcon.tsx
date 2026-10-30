import { memo, type ReactNode } from 'react';
import { REPO_ICONS } from './repoIconCatalog';
import { useRepoIcon, type RepoIconChoice } from '../store/repoIcons';

/** Icône donnée (aperçu, sélecteur) : rien pour un nom inconnu du catalogue. */
export function RepoIconGlyph({
  icon,
  size = 14,
  className,
}: {
  icon: RepoIconChoice;
  size?: number;
  className?: string;
}) {
  // SVG du dépôt : dans une `<img>` (aucun script exécuté), à la taille des autres icônes.
  if (icon.data) {
    return (
      <img
        src={icon.data}
        width={size}
        height={size}
        alt=""
        draggable={false}
        className={`repo-glyph svg${className ? ` ${className}` : ''}`}
      />
    );
  }
  const Icon = REPO_ICONS[icon.name];
  if (!Icon) return null;
  return (
    <Icon
      size={size}
      className={`repo-glyph${className ? ` ${className}` : ''}`}
      style={{ color: `var(--tg-${icon.color})` }}
      aria-hidden
    />
  );
}

/**
 * Icône du dépôt `path`, s'il en a une (sinon `fallback`). Astuce React : `memo` + un sélecteur étroit
 * (`useRepoIcon`) : changer l'icône d'un dépôt ne redessine que ses propres icônes.
 */
export const RepoIcon = memo(function RepoIcon({
  path,
  size,
  className,
  fallback = null,
}: {
  path: string;
  size?: number;
  className?: string;
  fallback?: ReactNode;
}) {
  const icon = useRepoIcon(path);
  return icon ? <RepoIconGlyph icon={icon} size={size} className={className} /> : fallback;
});
