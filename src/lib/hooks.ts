/** Hooks que Gitsune lance lors de ses propres opérations (voir crates/gitsune-core/hooks.rs). */
export const RUN_BY_GITSUNE = new Set([
  'pre-commit',
  'prepare-commit-msg',
  'commit-msg',
  'post-commit',
  'pre-merge-commit',
  'post-merge',
  'pre-rebase',
  'post-rewrite',
  'post-checkout',
  'post-index-change',
  'pre-push',
  'reference-transaction',
]);
