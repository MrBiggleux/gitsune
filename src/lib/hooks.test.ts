import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { translate } from '../i18n';
import { hookCompletions, scriptVariables, type HookCompletionTexts } from './hookCompletions';
import { hookArguments, hookTemplate, scriptLanguage } from './hooks';

describe('hooks : langage, paramètres et modèle', () => {
  it('reconnaît le langage d’après la ligne #!', () => {
    expect(scriptLanguage('#!/bin/sh\nexit 0')).toBe('shell');
    expect(scriptLanguage('#!/usr/bin/env bash\n')).toBe('shell');
    expect(scriptLanguage('#!/usr/bin/env python3\n')).toBe('python');
    expect(scriptLanguage('#!/usr/bin/env -S node --no-warnings\n')).toBe('javascript');
    expect(scriptLanguage('#!/usr/bin/perl -w\n')).toBe('perl');
    expect(scriptLanguage('#!/usr/bin/env pwsh')).toBe('powershell');
    expect(scriptLanguage('echo sans ligne #!')).toBe('shell');
    expect(scriptLanguage('')).toBe('shell');
  });

  it('lit les arguments d’un texte d’aide, dans chaque langue', () => {
    for (const language of ['fr', 'en', 'sr']) {
      const args = hookArguments(translate(language, 'hooks.params.post-checkout'));
      expect(args.map((a) => a.name)).toEqual(['$1', '$2', '$3']);
      expect(args.every((a) => a.detail.length > 0)).toBe(true);
    }
    expect(hookArguments(translate('fr', 'hooks.params.pre-commit'))).toEqual([]);
  });

  it('prépare un nouveau hook commenté', () => {
    expect(hookTemplate('commit-msg', '$1 : fichier\nRefus : code non nul')).toBe(
      '#!/bin/sh\n# commit-msg\n# $1 : fichier\n# Refus : code non nul\n\nexit 0\n',
    );
  });
});

const texts: HookCompletionTexts = {
  params: '$1 : nom du remote\n$2 : adresse du remote',
  snippets: {
    if: 'si',
    ifElse: 'si sinon',
    for: 'pour',
    while: 'tant que',
    case: 'cas',
    function: 'fonction',
    stagedFiles: 'indexés',
    readInput: 'entrée',
    fail: 'refus',
  },
  variables: {
    gitDir: 'git',
    indexFile: 'index',
    status: 'code',
    count: 'nombre',
    all: 'tous',
    script: 'script',
  },
};

/** Propositions au curseur `|` du texte. */
function complete(text: string, hook = 'pre-push', explicit = false) {
  const pos = text.indexOf('|');
  const doc = text.replace('|', '');
  const context = new CompletionContext(EditorState.create({ doc }), pos, explicit);
  const result = hookCompletions(hook, texts)(context);
  if (!result || result instanceof Promise) return null;
  return { from: result.from, labels: result.options.map((o) => o.label) };
}

describe('hooks : auto-complétion', () => {
  it('propose les variables après $, arguments du hook en tête', () => {
    const result = complete('remote=x\necho "$|"');
    expect(result?.from).toBe(15);
    expect(result?.labels.slice(0, 2)).toEqual(['$1', '$2']);
    expect(result?.labels).toContain('$GIT_DIR');
    expect(result?.labels).toContain('$remote');
  });

  it('entre accolades, sans le $ et avec l’accolade fermante', () => {
    const context = new CompletionContext(EditorState.create({ doc: 'echo ${GI' }), 9, false);
    const result = hookCompletions('pre-push', texts)(context) as {
      from: number;
      options: { label: string; apply?: unknown }[];
    };
    expect(result.from).toBe(7);
    expect(result.options.find((o) => o.label === 'GIT_DIR')?.apply).toBe('GIT_DIR}');
  });

  it('sous-commandes puis options de git', () => {
    expect(complete('git di|')?.labels).toContain('diff-index');
    const options = complete('files=$(git diff --ca|');
    expect(options?.labels).toContain('--cached');
    expect(options?.from).toBe(17);
  });

  it('mots-clés, modèles et commandes ; rien dans un commentaire', () => {
    const labels = complete('wh|')?.labels ?? [];
    expect(labels).toContain('while');
    expect(labels.filter((l) => l === 'while').length).toBe(3); // mot-clé, boucle, entrée
    expect(complete('# commentaire wh|')).toBeNull();
    expect(complete('#!/bin/s|')).toBeNull();
    expect(complete('echo $#|')).not.toBeNull();
    expect(complete('|')).toBeNull();
  });

  it('variables du script', () => {
    expect(
      scriptVariables(
        'name=1\nlocal count=2\nwhile read -r old new ref; do\nfor file in $files; do',
      ).sort(),
    ).toEqual(['count', 'file', 'name', 'new', 'old', 'ref']);
  });
});
