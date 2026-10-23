import { describe, expect, it } from 'vitest';
import {
  hasLabelPrefixes,
  labelsOf,
  legacyScanPath,
  moveAssignments,
  matchesLabels,
  nextLabelColor,
  parseLabelQuery,
  toggleAssignment,
  withoutLabel,
  type RepoLabel,
} from './repoLabels';

const labels: RepoLabel[] = [
  { id: 'perso', name: 'Perso', color: 'blue' },
  { id: 'travail', name: 'Travail', color: 'green' },
  { id: 'archive', name: 'Archive', color: 'grey' },
];

describe('étiquettes des dépôts', () => {
  it('retrouve les étiquettes posées sous l’ancien chemin d’une recherche', () => {
    expect(legacyScanPath('/home/me/lien', 'perso/app')).toBe('/home/me/lien/perso/app');
    expect(legacyScanPath('/home/me/lien/', '')).toBe('/home/me/lien/');
    expect(legacyScanPath('C:\\Dev', 'perso/app')).toBe('C:\\Dev\\perso\\app');
    const a = { '/lien/app': ['perso'], '/vrai/app': ['travail'], '/autre': ['perso'] };
    expect(moveAssignments(a, [['/lien/app', '/vrai/app']])).toEqual({
      '/vrai/app': ['travail', 'perso'],
      '/autre': ['perso'],
    });
    // Rien à déplacer : pas de nouvel objet (le store n'est pas réécrit).
    expect(
      moveAssignments(a, [
        ['/vrai/app', '/vrai/app'],
        ['/rien', '/x'],
      ]),
    ).toBeNull();
  });

  it('ajoute et retire une étiquette', () => {
    let a = toggleAssignment({}, '/a', 'perso');
    a = toggleAssignment(a, '/a', 'travail');
    expect(a).toEqual({ '/a': ['perso', 'travail'] });
    a = toggleAssignment(a, '/a', 'perso');
    a = toggleAssignment(a, '/a', 'travail');
    // Plus aucune étiquette : l'entrée disparaît.
    expect(a).toEqual({});
  });

  it('supprime une étiquette de tous les dépôts', () => {
    const a = { '/a': ['perso'], '/b': ['perso', 'travail'] };
    expect(withoutLabel(a, 'perso')).toEqual({ '/b': ['travail'] });
  });

  it('liste les étiquettes d’un dépôt dans l’ordre des définitions', () => {
    const a = { '/a': ['archive', 'perso'] };
    expect(labelsOf(labels, a, '/a').map((l) => l.name)).toEqual(['Perso', 'Archive']);
    expect(labelsOf(labels, a, '/b')).toEqual([]);
  });

  it('filtre en OU', () => {
    const a = { '/a': ['perso'], '/b': ['travail'] };
    expect(matchesLabels(a, '/a', [])).toBe(true);
    expect(matchesLabels(a, '/a', ['perso', 'archive'])).toBe(true);
    expect(matchesLabels(a, '/b', ['perso'])).toBe(false);
    expect(matchesLabels(a, '/c', ['perso'])).toBe(false);
  });

  it('lit les #étiquettes d’une recherche', () => {
    expect(parseLabelQuery('  #Trav gitsune # ')).toEqual({
      labels: ['trav'],
      words: ['gitsune'],
    });
    expect(hasLabelPrefixes(labels.slice(0, 2), ['trav', 'per'])).toBe(true);
    expect(hasLabelPrefixes(labels.slice(0, 1), ['trav'])).toBe(false);
  });

  it('choisit une couleur libre', () => {
    expect(nextLabelColor([])).toBe('blue');
    expect(nextLabelColor(labels)).toBe('red');
  });
});
