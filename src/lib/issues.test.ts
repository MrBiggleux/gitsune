import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ISSUE_QUERY,
  boardColumns,
  isDefaultQuery,
  issueBranchName,
  labelColors,
  optionColorVar,
} from './issues';
import { parseInline, parseMarkdown } from './markdown';
import type { ProjectBoard, ProjectItem } from './types';

describe('labelColors', () => {
  it('choisit le texte le plus lisible selon la luminance du fond', () => {
    expect(labelColors('d73a4a').color).toBe('#fff');
    expect(labelColors('a2eeef').color).toBe('#111');
    expect(labelColors('ffffff').color).toBe('#111');
    expect(labelColors('0052cc').color).toBe('#fff');
    expect(labelColors('#fbca04').color).toBe('#111');
    expect(labelColors('d73a4a').background).toBe('rgb(215 58 74)');
  });

  it('se rabat sur un gris pour une couleur illisible', () => {
    expect(labelColors('pas-une-couleur').background).toBe('rgb(139 148 158)');
    expect(labelColors('abc').background).toBe('rgb(170 187 204)');
  });
});

describe('issueBranchName', () => {
  it('fait un nom court, sans accents ni caractères interdits', () => {
    expect(issueBranchName(62, 'Le graphe saccade au-delà de 50 000 commits')).toBe(
      'issue-62-le-graphe-saccade-au-dela',
    );
    expect(issueBranchName(7, 'Push refusé : « jeton » expiré ?!')).toBe(
      'issue-7-push-refuse-jeton-expire',
    );
    expect(issueBranchName(3, '***')).toBe('issue-3');
    expect(issueBranchName(9, 'Fix crash', 'fix')).toBe('fix-9-fix-crash');
  });
});

describe('requête par défaut', () => {
  it('reconnaît les issues ouvertes sans filtre', () => {
    expect(isDefaultQuery(DEFAULT_ISSUE_QUERY)).toBe(true);
    expect(isDefaultQuery({ ...DEFAULT_ISSUE_QUERY, search: '  ' })).toBe(true);
    expect(isDefaultQuery({ ...DEFAULT_ISSUE_QUERY, labels: ['bug'] })).toBe(false);
    expect(isDefaultQuery({ ...DEFAULT_ISSUE_QUERY, state: 'all' })).toBe(false);
  });
});

describe('boardColumns', () => {
  const item = (id: string, status: string | null) => ({ id, status }) as ProjectItem;
  const board = (items: ProjectItem[]) =>
    ({
      statusField: {
        id: 'F',
        name: 'Status',
        kind: 'single-select',
        options: [
          { id: 'todo', name: 'Todo', color: 'gray', description: null },
          { id: 'done', name: 'Done', color: 'green', description: null },
        ],
      },
      items,
    }) as unknown as ProjectBoard;

  it('range les éléments par option, « Sans statut » en tête si besoin', () => {
    const columns = boardColumns(
      board([item('a', 'done'), item('b', null), item('c', 'todo'), item('d', 'supprimée')]),
    );
    expect(columns.map((c) => c.option?.id ?? null)).toEqual([null, 'todo', 'done']);
    expect(columns[0].items.map((i) => i.id)).toEqual(['b', 'd']);
    expect(boardColumns(board([item('a', 'todo')])).length).toBe(2);
  });

  it('traduit les couleurs nommées en variables du thème', () => {
    expect(optionColorVar('green')).toBe('var(--ok)');
    expect(optionColorVar(null)).toBe('var(--text-faint)');
  });
});

describe('parseMarkdown', () => {
  it('reconnaît titres, listes, tâches, citations et code', () => {
    const blocks = parseMarkdown(
      [
        '### Étapes',
        '1. Cloner',
        '2. Ouvrir',
        '',
        '- [x] fait',
        '- [ ] à faire',
        '',
        '> cité',
        '',
        '```ts',
        'const a = 1; // <b>pas du HTML</b>',
        '```',
        'Fin du texte',
        'sur deux lignes',
      ].join('\n'),
    );
    expect(blocks.map((b) => b.kind)).toEqual([
      'heading',
      'list',
      'list',
      'quote',
      'code',
      'paragraph',
    ]);
    const tasks = blocks[2] as Extract<(typeof blocks)[number], { kind: 'list' }>;
    expect(tasks.items.map((i) => i.checked)).toEqual([true, false]);
    expect(blocks[4]).toEqual({
      kind: 'code',
      language: 'ts',
      text: 'const a = 1; // <b>pas du HTML</b>',
    });
  });

  it('analyse les éléments en ligne sans accepter de liens dangereux', () => {
    expect(parseInline('**gras** et `code` et *it*')).toEqual([
      { kind: 'strong', children: [{ kind: 'text', text: 'gras' }] },
      { kind: 'text', text: ' et ' },
      { kind: 'code', text: 'code' },
      { kind: 'text', text: ' et ' },
      { kind: 'em', children: [{ kind: 'text', text: 'it' }] },
    ]);
    expect(parseInline('[doc](https://example.com)')[0]).toMatchObject({
      kind: 'link',
      href: 'https://example.com',
    });
    expect(parseInline('[piège](javascript:alert(1))')[0]).toEqual({
      kind: 'text',
      text: 'piège',
    });
    expect(parseInline('snake_case_name')).toEqual([{ kind: 'text', text: 'snake_case_name' }]);
  });
});
