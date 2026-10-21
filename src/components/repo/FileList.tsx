import { memo, type ReactNode } from 'react';
import { STATUS_LABEL, STATUS_LETTER, splitPath } from '../../lib/format';
import type { FileChange } from '../../lib/types';

/** Lettre de statut colorée (A, M, D, R…). */
export const StatusLetter = ({ status }: { status: FileChange['status'] }) => (
  <span className={`status-letter ${status}`} title={STATUS_LABEL[status]}>
    {STATUS_LETTER[status]}
  </span>
);

/**
 * Liste de fichiers modifiés : statut, dossier discret et nom, nombre de lignes ajoutées
 * et supprimées. `actions` : boutons affichés au survol d'une ligne.
 */
export const FileList = memo(function FileList({
  files,
  selected,
  onOpen,
  onContextMenu,
  actions,
}: {
  files: FileChange[];
  selected?: string | null;
  onOpen: (file: FileChange) => void;
  onContextMenu?: (e: React.MouseEvent, file: FileChange) => void;
  actions?: (file: FileChange) => ReactNode;
}) {
  return (
    <div className="file-list" role="list">
      {files.map((file) => {
        const { dir, file: name } = splitPath(file.path);
        return (
          <div
            key={file.path}
            role="listitem"
            className={`file-row${selected === file.path ? ' selected' : ''}`}
            onClick={() => onOpen(file)}
            onContextMenu={onContextMenu && ((e) => onContextMenu(e, file))}
            title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
          >
            <StatusLetter status={file.status} />
            <span className="file-path">
              <span className="file-name">{name}</span>
              {dir && <span className="file-dir">{dir}</span>}
            </span>
            {(file.additions > 0 || file.deletions > 0) && (
              <span className="file-stats">
                {file.additions > 0 && <span className="add">+{file.additions}</span>}
                {file.deletions > 0 && <span className="del">−{file.deletions}</span>}
              </span>
            )}
            {file.binary && <span className="badge">binaire</span>}
            {actions && (
              <span className="file-actions" onClick={(e) => e.stopPropagation()}>
                {actions(file)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
});
