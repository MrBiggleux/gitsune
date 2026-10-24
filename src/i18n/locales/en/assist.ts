import type { Messages } from '../../index';

/** AI helpers: settings (provider, model, key) and commit message writing. */
export const assist: Messages['assist'] = {
  intro:
    'Gitsune can write your commit messages and hook scripts with Claude, Anthropic’s model. Nothing is sent until you ask: for a commit message, only the staged diff and the summaries of the latest commits go to Anthropic’s API, with your key; for a hook, the script and your request.',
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
  hook: {
    open: 'Write with AI',
    title: 'What should this hook do?',
    placeholder:
      'E.g. reject the commit if a staged file contains “console.log” — or, for an existing script: add a check of the message format',
    desc: 'The current script and your request are sent to Claude. Its proposal replaces the editor content: review it before saving.',
    generate: 'Write',
    stop: 'Stop',
    close: 'Close AI help',
    writing: 'Writing…',
    proposed: 'Script proposed by AI: review it before saving.',
    undo: 'Back to the previous script',
    failed: 'Could not write the script',
    setup: 'AI assistance is not set up yet (provider and API key).',
    openSettings: 'Open Settings › AI',
  },
};
