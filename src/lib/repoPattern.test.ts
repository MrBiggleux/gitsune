import { describe, expect, it } from 'vitest';
import { matchesRepo, parseRepoPattern } from './repoPattern';

const names = ['equipe-api', 'equipe-web', 'equipe-web-legacy', 'paie-api', 'outils'];
const pick = (text: string) => names.filter((n) => matchesRepo(parseRepoPattern(text), n));

describe('filtre des noms de dépôts', () => {
  it('sans motif : tout', () => {
    expect(pick('')).toEqual(names);
    expect(pick('  ,  ')).toEqual(names);
  });

  it('texte contenu, ou motif avec *', () => {
    expect(pick('web')).toEqual(['equipe-web', 'equipe-web-legacy']);
    expect(pick('equipe-*')).toEqual(['equipe-api', 'equipe-web', 'equipe-web-legacy']);
    expect(pick('*-api')).toEqual(['equipe-api', 'paie-api']);
    expect(pick('EQUIPE-API')).toEqual(['equipe-api']);
  });

  it('plusieurs motifs et exclusions', () => {
    expect(pick('equipe-*, outils')).toEqual([
      'equipe-api',
      'equipe-web',
      'equipe-web-legacy',
      'outils',
    ]);
    expect(pick('equipe-* !*legacy')).toEqual(['equipe-api', 'equipe-web']);
    expect(pick('!paie')).toEqual(['equipe-api', 'equipe-web', 'equipe-web-legacy', 'outils']);
  });

  it('caractères spéciaux pris littéralement', () => {
    expect(matchesRepo(parseRepoPattern('a.b'), 'axb')).toBe(false);
    expect(matchesRepo(parseRepoPattern('a.b'), 'x-a.b')).toBe(true);
  });
});
