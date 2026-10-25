import { describe, expect, it } from 'vitest';
import { addTemplate, HOOK_TEMPLATES } from './hookTemplates';
import { KNOWN_HOOKS } from './hooks';

const template = HOOK_TEMPLATES.find((t) => t.id === 'diffCheck')!;

describe('modèles de hooks', () => {
  it('chaque modèle est un script sh pour un hook de Git', () => {
    for (const t of HOOK_TEMPLATES) {
      expect(KNOWN_HOOKS).toContain(t.hook);
      expect(t.script.startsWith('#!/bin/sh\n')).toBe(true);
    }
    expect(new Set(HOOK_TEMPLATES.map((t) => t.id)).size).toBe(HOOK_TEMPLATES.length);
  });

  it('hook vide : le modèle tel quel', () => {
    expect(addTemplate('#!/bin/sh\n# pre-commit\n# commentaire\n\nexit 0\n', template, 'X')).toBe(
      template.script,
    );
  });

  it('hook existant : modèle ajouté dans un sous-shell, avant le exit 0 final', () => {
    const merged = addTemplate(
      '#!/bin/sh\nnpm run lint || exit 1\n\nexit 0\n',
      template,
      'Espaces',
    );
    expect(merged.startsWith('#!/bin/sh\nnpm run lint || exit 1\n')).toBe(true);
    expect(merged).toContain('# --- Espaces (modèle Gitsune) ---\n(\n');
    expect(merged).toContain('git diff --cached --check');
    expect(merged.trimEnd().endsWith(') || exit 1\n\nexit 0')).toBe(true);
    // Sans exit final : à la suite.
    expect(addTemplate('#!/bin/sh\necho hi', template, 'E').endsWith(') || exit 1\n')).toBe(true);
  });
});
