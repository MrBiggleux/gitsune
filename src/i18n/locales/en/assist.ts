import type { Messages } from '../../index';

/** AI helpers: settings (provider, model, key) and commit message writing. */
export const assist: Messages['assist'] = {
  intro:
    'Gitsune can write your commit messages with Claude, Anthropic’s model. Nothing is sent until you ask: for a commit message, only the staged diff and the summaries of the latest commits go to Anthropic’s API, with your key.',
  provider: 'Provider',
  providerDesc: 'When disabled, AI helpers send nothing.',
  off: 'Disabled',
  anthropic: 'Claude (Anthropic)',
  model: 'Model',
  modelDesc:
    'Price per million tokens (input / output), billed by Anthropic to your account. A commit message uses a few thousand.',
  modelHints: {
    'claude-haiku-5-5': 'Fastest and cheapest',
    'claude-sonnet-5-5': 'Fast and sharper',
    'claude-opus-5-5': 'Most capable',
  },
  key: 'API key',
  keyDesc: 'Stored in the system keychain, never in a file.',
  keySaved: 'Key stored in the keychain',
  keyPlaceholder: 'sk-ant-…',
  createKey: 'Create a key',
  save: 'Save',
  verify: 'Verify',
  remove: 'Remove the key',
  verified: 'Valid key',
  saved: 'Key saved',
  removed: 'Key removed',
  checkFailed: 'Key not verified',
  saveFailed: 'Could not save the key',
  commit: {
    generate: 'Write the message with AI',
    stop: 'Writing: click to stop',
    setup: 'AI helpers to set up (Settings › AI)',
    nothingStaged: 'Stage some changes first',
    failed: 'Could not write the message',
    replaceTitle: 'Replace the message?',
    replaceMessage: 'The message already typed will be replaced by the one the AI suggests.',
    replace: 'Replace',
    truncated: {
      one: 'Diff too long: {count} file was only sent as a summary ({files})',
      other: 'Diff too long: {count} files were only sent as a summary ({files})',
    },
  },
};
