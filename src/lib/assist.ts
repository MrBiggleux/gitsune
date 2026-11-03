/**
 * Aides IA côté interface : catalogue des fournisseurs et des modèles, langue de la consigne
 * et lecture de la réponse, repris du kit du Bestiaire (`@bestiaire/ai`, docs/ARCHITECTURE.md),
 * et lecture propre à Gitsune (message de commit, conflits). Le moteur (src-tauri/src/ai.rs,
 * `bestiaire-ai`) envoie la demande ; ce module ne dépend que de types et de fonctions pures.
 */
import { withoutFence, type AiProvider } from '@bestiaire/ai';
import type { ParsedConflicts } from './conflict';
import type { AiConflictPart } from './types';

export {
  AI_PROVIDERS,
  COMPATIBLE_EXAMPLES,
  COPILOT_AUTO,
  COPILOT_INSTALL_URL,
  DEFAULT_LOCAL_URL,
  DEFAULT_MODELS,
  formatPrice,
  knownModels,
  LOCAL_SERVERS,
  localServerOf,
  promptLanguage,
  providerInfo,
  withoutFence,
  withoutThinking,
  type AiKeyedService,
  type AiKeyHolder,
  type AiProvider,
  type KnownModel,
  type ModelTier,
} from '@bestiaire/ai';

/** Fournisseur des aides IA (rien n'est envoyé tant que sa clé ou sa connexion manque). */
export type AiService = AiProvider;

/**
 * Message de commit reçu (éventuellement incomplet, en cours de flux) : résumé (première
 * ligne) et description, sans bloc de code ni guillemets autour s'il y en a.
 */
export function splitCommitMessage(text: string): { summary: string; body: string } {
  const cleaned = withoutFence(text);
  const newline = cleaned.indexOf('\n');
  if (newline < 0) return { summary: cleaned.replace(/^["“«]\s*|\s*["”»]$/g, ''), body: '' };
  return {
    summary: cleaned.slice(0, newline).trim(),
    body: cleaned
      .slice(newline + 1)
      .replace(/^\s*\n/, '')
      .trimEnd(),
  };
}

/* ── Conflits ────────────────────────────────────────────────────────────── */

/** Lignes de contexte envoyées autour de chaque conflit. */
const CONFLICT_CONTEXT = 20;

/** Conflits d'un fichier, prêts à envoyer : chaque côté et quelques lignes autour. */
export function conflictParts(parsed: ParsedConflicts): AiConflictPart[] {
  const { chunks } = parsed;
  return chunks.flatMap((chunk, i) => {
    if (chunk.kind !== 'conflict') return [];
    const previous = chunks[i - 1];
    const next = chunks[i + 1];
    return [
      {
        index: chunk.index,
        before:
          previous?.kind === 'common' ? previous.lines.slice(-CONFLICT_CONTEXT).join('\n') : '',
        ours: chunk.ours.join('\n'),
        theirs: chunk.theirs.join('\n'),
        base: chunk.base?.join('\n') ?? null,
        after: next?.kind === 'common' ? next.lines.slice(0, CONFLICT_CONTEXT).join('\n') : '',
      },
    ];
  });
}

/** Proposition de l'IA pour un conflit : explication et lignes qui le remplacent. */
export interface AiResolution {
  why: string;
  lines: string[];
}

/**
 * Propositions lues dans la réponse (`<conflict n="1"><why>…</why><result>…</result>
 * </conflict>`), par rang de conflit (0, 1…). Seuls les blocs complets comptent : appelée
 * à chaque morceau du flux, elle fait apparaître les propositions une à une.
 */
export function parseAiResolutions(text: string): Map<number, AiResolution> {
  const found = new Map<number, AiResolution>();
  const block =
    /<conflict n="(\d+)">\s*<why>([\s\S]*?)<\/why>\s*<result>\r?\n?([\s\S]*?)<\/result>\s*<\/conflict>/g;
  for (const [, n, why, result] of text.matchAll(block)) {
    const body = result.replace(/\r?\n$/, '');
    const lines = body === '' ? [] : body.split(/\r?\n/);
    // Marqueurs de conflit laissés dans la proposition : inutilisable.
    if (lines.some((l) => /^(<{7}|={7}|>{7})( |$)/.test(l))) continue;
    found.set(Number(n) - 1, { why: why.trim(), lines });
  }
  return found;
}
