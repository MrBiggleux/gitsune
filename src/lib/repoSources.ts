import type { RepoDeployment, RepoTarget } from './types';

/** Destinations écrites sous forme de bloc géré dans un fichier d'instructions existant. */
const BLOCK_TARGETS: ReadonlySet<RepoTarget> = new Set([
  'agents-md',
  'claude-md',
  'claude-local-md',
  'copilot-instructions',
]);

export const isBlockTarget = (target: RepoTarget) => BLOCK_TARGETS.has(target);

/** Clé du bloc géré (`source/nom`) : seule entrée des empreintes d'un bloc. */
export const blockKeyOf = (d: RepoDeployment) =>
  isBlockTarget(d.target) ? (Object.keys(d.files)[0] ?? null) : null;
