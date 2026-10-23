import { describe, expect, it } from 'vitest';
import {
  checkConventional,
  conventionRules,
  DEFAULT_TYPES,
  parseHeader,
  spellSkip,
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

describe('en-tête ignoré par le correcteur', () => {
  it('ignore l’en-tête, y compris pendant sa saisie', () => {
    expect(spellSkip('feat(graphe)!: nouvelles voies', rules)).toBe(15);
    expect(spellSkip('feature: ajoute X', rules)).toBe(9);
    expect(spellSkip('perf', rules)).toBe(4);
    expect(spellSkip('fix(gra', rules)).toBe(7);
    expect(spellSkip('Corrige le bouton', rules)).toBe(0);
    expect(spellSkip('', rules)).toBe(0);
  });

  it('sans convention, seulement pour un type usuel', () => {
    expect(spellSkip('fix(ui): corrige', null)).toBe(9);
    expect(spellSkip('Fix: corrige', null)).toBe(5);
    expect(spellSkip('Note: à relire', null)).toBe(0);
    expect(spellSkip('Ajout', null)).toBe(0);
  });
});
