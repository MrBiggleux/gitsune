import { describe, expect, it } from 'vitest';
import { issueMentions, localNumber, mentionText } from './issueMentions';
import type { HostedRepo, IssueMention, IssueMentionKind } from './types';

const m = (
  number: number,
  repo: string | null,
  kind: IssueMentionKind,
  closes = false,
): IssueMention => ({ number, repo, kind, closes });

const hosted = (provider: HostedRepo['provider']): HostedRepo => ({
  provider,
  host: 'github.com',
  owner: 'MrBiggleux',
  name: 'gitsune',
  project: null,
  webUrl: 'https://github.com/MrBiggleux/gitsune',
});

describe('issueMentions (mêmes règles que le moteur)', () => {
  it('lit toutes les formes, sans doublon', () => {
    expect(
      issueMentions(
        'fix(graph): voies compactes (#12)\n\nFixes #34, voir aussi MrBiggleux/gitsune#5 et GH-7.\n' +
          'Closes: AB#1214\nRefs: https://github.com/contoso/web/issues/88#issuecomment-1\n' +
          'https://gitlab.com/groupe/sous/depot/-/issues/9 https://dev.azure.com/o/p/_workitems/edit/77\n' +
          'Fixes #12',
      ),
    ).toEqual([
      m(12, null, 'hash', true),
      m(34, null, 'hash', true),
      m(5, 'MrBiggleux/gitsune', 'hash'),
      m(7, null, 'github'),
      m(1214, null, 'azure', true),
      m(88, 'contoso/web', 'hash'),
      m(9, 'groupe/sous/depot', 'hash'),
      m(77, null, 'azure'),
    ]);
  });

  it('écarte les faux amis', () => {
    for (const message of [
      'couleur #fff et #12ab',
      'entité &#169; et a#12',
      'https://example.com/doc#12 et http://x.org/pull/3',
      'identifiant #12345678',
      'C# 12 et F#',
      '#0',
      'https://github.com/a/b/issues/notanumber',
      'lien:/#4 et ://a/b#3',
    ])
      expect(issueMentions(message), message).toEqual([]);
    expect(issueMentions('#3')[0].number).toBe(3);
    expect(issueMentions('(voir #4)')[0].number).toBe(4);
  });
});

describe('affichage des mentions', () => {
  it('rattache la mention au dépôt courant si possible', () => {
    expect(localNumber(m(5, 'mrbiggleux/GITSUNE', 'hash'), hosted('github'))).toBe(5);
    expect(localNumber(m(5, 'contoso/web', 'hash'), hosted('github'))).toBeNull();
    expect(localNumber(m(7, null, 'github'), hosted('github'))).toBe(7);
    expect(localNumber(m(7, null, 'github'), hosted('gitlab'))).toBeNull();
    expect(localNumber(m(9, null, 'azure'), hosted('azure'))).toBe(9);
    expect(localNumber(m(9, null, 'hash'), hosted('azure'))).toBeNull();
    expect(localNumber(m(9, null, 'azure'), hosted('github'))).toBeNull();
    expect(localNumber(m(9, null, 'hash'), null)).toBeNull();
  });

  it('écrit la pastille', () => {
    expect(mentionText(m(12, null, 'hash'), true)).toBe('#12');
    expect(mentionText(m(3, 'MrBiggleux/loggy', 'hash'), false)).toBe('loggy#3');
    expect(mentionText(m(4, null, 'azure'), false)).toBe('AB#4');
  });
});
