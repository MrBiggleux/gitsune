import { describe, expect, it } from 'vitest';
import {
  checkConventional,
  conventionRules,
  DEFAULT_TYPES,
  parseHeader,
  templateDraft,
  toggleBreaking,
  typeSuggestions,
  withScope,
  withType,
} from './commitConvention';
import type { RepoSettings } from './types';

const rules = { types: DEFAULT_TYPES, scopes: [] };

describe('en-tête Conventional Commits', () => {
  it('lit type, portée, ! et description', () => {
    expect(parseHeader('feat(graphe)!: nouvelles voies')).toEqual({
      type: 'feat',
      scope: 'graphe',
      breaking: true,
      description: 'nouvelles voies',
      prefix: 15,
    });
    expect(parseHeader('fix: corrige')?.scope).toBeNull();
    expect(parseHeader('Corrige le bouton')).toBeNull();
  });

  it('signale ce qui ne va pas, sans rien dire d’un message conforme ou vide', () => {
    expect(checkConventional('', rules)).toBeNull();
    expect(checkConventional('feat: ajoute X', rules)).toBeNull();
    expect(checkConventional('feat(ui,core)!: ajoute X', rules)).toBeNull();
    expect(checkConventional("Merge branch 'x' into develop", rules)).toBeNull();
    expect(checkConventional('ajoute X', rules)).toEqual({ kind: 'format' });
    expect(checkConventional('feature: ajoute X', rules)).toEqual({
      kind: 'type',
      type: 'feature',
    });
    expect(checkConventional('feat:ajoute X', rules)).toEqual({ kind: 'description' });
    expect(checkConventional('feat: ', rules)).toEqual({ kind: 'description' });
    expect(checkConventional('feat(): x', rules)).toEqual({ kind: 'emptyScope' });
    const scoped = { types: DEFAULT_TYPES, scopes: ['ui', 'core'] };
    expect(checkConventional('fix(ui): x', scoped)).toBeNull();
    expect(checkConventional('fix(api): x', scoped)).toEqual({ kind: 'scope', scope: 'api' });
  });
});

describe('saisie assistée', () => {
  it('propose les types qui commencent par le mot tapé', () => {
    expect(typeSuggestions('', ['feat', 'fix'])).toEqual(['feat', 'fix']);
    expect(typeSuggestions('f', DEFAULT_TYPES)).toEqual(['feat', 'fix']);
    expect(typeSuggestions('re', DEFAULT_TYPES)).toEqual(['refactor', 'revert']);
    expect(typeSuggestions('feat: x', DEFAULT_TYPES)).toEqual([]);
    expect(typeSuggestions('Corrige le bouton', DEFAULT_TYPES)).toEqual([]);
  });

  it('change le type, la portée et la marque « ! » en gardant la description', () => {
    expect(withType('fe', 'feat')).toBe('feat: ');
    expect(withType('Corrige le bouton', 'fix')).toBe('fix: Corrige le bouton');
    expect(withType('feat(ui)!: x', 'fix')).toBe('fix(ui)!: x');
    expect(withScope('feat: x', 'ui')).toBe('feat(ui): x');
    expect(withScope('feat(ui): x', null)).toBe('feat: x');
    expect(toggleBreaking('feat(ui): x')).toBe('feat(ui)!: x');
    expect(toggleBreaking('feat(ui)!: x')).toBe('feat(ui): x');
  });
});

describe('modèle de message', () => {
  it('préremplit sans les commentaires, qui deviennent l’indication', () => {
    expect(templateDraft('feat: \n\nCorps\n# Pourquoi ?\n# Ticket\n')).toEqual({
      summary: 'feat:',
      body: 'Corps',
      hint: 'Pourquoi ?\nTicket',
    });
    expect(templateDraft(null)).toBeNull();
  });
});

describe('règles d’un dépôt', () => {
  it('types par défaut si le dépôt n’en donne pas', () => {
    const settings = { convention: 'conventional', conventionTypes: [], conventionScopes: ['ui'] };
    expect(conventionRules(settings as unknown as RepoSettings)).toEqual({
      types: DEFAULT_TYPES,
      scopes: ['ui'],
    });
    expect(conventionRules(null)).toBeNull();
  });
});
