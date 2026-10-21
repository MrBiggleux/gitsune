import { describe, expect, it } from 'vitest';
import { spellTokens } from './tokenize';

const words = (text: string) => spellTokens(text).map((t) => t.word);

describe('spellTokens', () => {
  it('découpe les mots en gardant apostrophes et traits d’union', () => {
    expect(words('Corrige l’état, peut-être (voir doc).')).toEqual([
      'Corrige',
      'l’état',
      'peut-être',
      'voir',
      'doc',
    ]);
  });

  it('donne la position de chaque mot', () => {
    const text = 'fix: ajoute un test';
    for (const t of spellTokens(text)) expect(text.slice(t.start, t.end)).toBe(t.word);
  });

  it('ignore le préfixe Conventional Commits', () => {
    expect(words('feat(graphe)!: colore les voies')).toEqual(['colore', 'les', 'voies']);
    expect(words('chore: maj')).toEqual(['maj']);
  });

  it('ignore le code, les URL, les chemins et les identifiants', () => {
    expect(
      words(
        'Voir `useMemo` et https://exemple.fr/doc, src/lib/graph.ts, App.tsx, ' +
          'computeTheme, snake_case, #12, PROJ-42, a1b2c3d, v1.2.3, API, @MrBiggleux, a@b.fr',
      ),
    ).toEqual(['Voir', 'et']);
    expect(words('avant\n```\nconst x = 1;\n```\naprès')).toEqual(['avant', 'après']);
  });

  it('ignore les lettres isolées', () => {
    expect(words('a b c mot')).toEqual(['mot']);
  });
});
