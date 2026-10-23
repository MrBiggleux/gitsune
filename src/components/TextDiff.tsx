import { memo, useMemo } from 'react';
import { diffLines, type TextDiffLine } from '../lib/textDiff';

/**
 * Diff ligne à ligne de deux petits textes (fichier du dépôt / nouvelle version d'une
 * source partagée). Pas de virtualisation : réservé à des fichiers de quelques centaines de
 * lignes (`diffLines` borne le calcul).
 */
export function TextDiff({
  oldText,
  newText,
  label,
}: {
  oldText: string;
  newText: string;
  label?: string;
}) {
  // Astuce React : le diff (quadratique) n'est recalculé que si l'un des textes change.
  const lines = useMemo(() => diffLines(oldText, newText), [oldText, newText]);
  return (
    <div className="text-diff mono" role="table" aria-label={label}>
      {lines.map((line, i) => (
        <DiffRow key={i} line={line} />
      ))}
    </div>
  );
}

const SIGNS = { same: ' ', removed: '−', added: '+' } as const;

const DiffRow = memo(function DiffRow({ line }: { line: TextDiffLine }) {
  return (
    <div className={`text-diff-line ${line.kind}`} role="row">
      <span className="text-diff-no">{line.oldNo ?? ''}</span>
      <span className="text-diff-no">{line.newNo ?? ''}</span>
      <span className="text-diff-sign" aria-hidden>
        {SIGNS[line.kind]}
      </span>
      <span className="text-diff-text">{line.text || ' '}</span>
    </div>
  );
});
