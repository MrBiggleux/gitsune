import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { conflictParts, parseAiResolutions, type AiResolution } from '../../lib/assist';
import { backend } from '../../lib/backend';
import type { ParsedConflicts } from '../../lib/conflict';
import type { ConflictFile } from '../../lib/types';
import { aiOptions, streamAi } from '../../store/assist';
import { notify } from '../../store/toasts';

/**
 * Propositions déjà reçues, par fichier et contenu : revenir sur un fichier (ou rouvrir
 * l'assistant) ne refait pas la demande tant que le fichier n'a pas changé.
 */
const cache = new Map<string, Map<number, AiResolution>>();
/** Au-delà, les plus anciennes propositions sont oubliées (les clés contiennent les fichiers). */
const CACHE_SIZE = 20;
const cacheKey = (repo: string, file: ConflictFile) => `${repo}\n${file.path}\n${file.current}`;

/**
 * Aide IA de l'assistant de conflits : demande à Claude une résolution pour chaque
 * conflit du fichier ; les propositions arrivent une à une pendant le flux.
 */
export function useAiResolutions(repo: string, file: ConflictFile, parsed: ParsedConflicts) {
  const key = cacheKey(repo, file);
  const [proposals, setProposals] = useState<Map<number, AiResolution>>(
    () => cache.get(key) ?? new Map(),
  );
  const [running, setRunning] = useState<string | null>(null);
  // Astuce React : la demande en cours dans une ref, pour l'interrompre au démontage
  // (changement de fichier) sans relancer l'effet.
  const current = useRef<string | null>(null);
  useEffect(() => {
    return () => {
      if (current.current) void backend.aiCancel(current.current);
    };
  }, []);

  const start = async () => {
    if (running) return;
    const opId = crypto.randomUUID();
    current.current = opId;
    setRunning(opId);
    setProposals(new Map());
    let shown = 0;
    try {
      const result = await streamAi(
        (op) =>
          backend.aiResolveConflicts(
            {
              ...aiOptions(),
              file: file.path,
              oursLabel: file.oursLabel,
              theirsLabel: file.theirsLabel,
              conflicts: conflictParts(parsed),
            },
            op,
          ),
        (text) => {
          // Nouvel état seulement quand une proposition de plus est complète.
          const found = parseAiResolutions(text);
          if (found.size === shown) return;
          shown = found.size;
          setProposals(found);
        },
        opId,
      );
      const found = parseAiResolutions(result.text);
      setProposals(found);
      if (found.size) {
        cache.set(key, found);
        if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
      } else if (!result.cancelled) notify.info(t('assist.conflicts.none'));
      if (result.omitted) notify.info(t('assist.conflicts.omitted', { count: result.omitted }));
    } catch (error) {
      notify.error(t('assist.conflicts.failed'), error, { path: repo });
    } finally {
      current.current = null;
      setRunning(null);
    }
  };

  const stop = () => {
    if (running) void backend.aiCancel(running);
  };

  return { proposals, running: !!running, start, stop };
}
