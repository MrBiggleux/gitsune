import type { FlowConfig, FlowKind } from './types';

/** Types de branches Git Flow et branche de départ (libellés : `dialogs.flow.kinds.*`). */
export const FLOW_KINDS: { kind: FlowKind; from: 'develop' | 'master' }[] = [
  { kind: 'feature', from: 'develop' },
  { kind: 'bugfix', from: 'develop' },
  { kind: 'release', from: 'develop' },
  { kind: 'hotfix', from: 'master' },
  { kind: 'support', from: 'master' },
];

/** Type Git Flow d'une branche locale d'après son préfixe (`null` : branche ordinaire). */
export function flowKindOf(config: FlowConfig, branch: string): FlowKind | null {
  return (
    FLOW_KINDS.find(({ kind }) => config.prefixes[kind] && branch.startsWith(config.prefixes[kind]))
      ?.kind ?? null
  );
}

/** Release et hotfix : mergées aussi dans la production, avec un tag de version. */
export const isTaggedKind = (kind: FlowKind) => kind === 'release' || kind === 'hotfix';
