import type { Messages } from '../../index';

export const spell: Messages['spell'] = {
  title: 'Spelling',
  enabled: 'Check spelling',
  enabledDesc:
    'Underlines unknown words in the commit message. Code (`…`), URLs, paths, identifiers and issue references are ignored. Everything stays on your computer.',
  languages: 'Checked languages',
  repoLanguages: 'Languages for this repository',
  languagesDesc: 'A word is accepted if it exists in any of the chosen languages.',
  dictionary: 'Personal dictionary',
  dictionaryDesc: 'Words that are always accepted (project names, jargon…).',
  dictionaryEmpty: 'No words yet: right-click an underlined word, “Add to dictionary”.',
  addPlaceholder: 'Add a word…',
  add: 'Add',
  remove: 'Remove {word}',
  addWord: 'Add to dictionary',
  ignore: 'Ignore',
  noSuggestion: 'No suggestions',
  enable: 'Enable spell checking',
  disable: 'Disable spell checking',
  button: 'Spelling: checked languages',
};
