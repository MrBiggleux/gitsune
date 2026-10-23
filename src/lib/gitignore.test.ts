import { describe, expect, it } from 'vitest';
import {
  extensionOf,
  ignoreMatcher,
  previewIgnore,
  ruleForExtension,
  ruleForFile,
  ruleForFolder,
} from './gitignore';

describe('règles .gitignore', () => {
  it('construit les règles des menus', () => {
    expect(ruleForFolder('src/gen/')).toBe('/src/gen/');
    expect(ruleForExtension(extensionOf('logs/app.log')!)).toBe('*.log');
    expect(extensionOf('Makefile')).toBeNull();
    expect(extensionOf('.env')).toBeNull();
    expect(ruleForFile('docs/brouillon.md')).toBe('/docs/brouillon.md');
  });

  it('évalue les motifs comme Git', () => {
    const m = ignoreMatcher('# c\n*.log\n!garder.log\n/build/\ndocs/**/*.tmp\nnode_modules/\n');
    expect(m('trace.log', false)).toBe(true);
    expect(m('a/b/trace.log', false)).toBe(true);
    expect(m('garder.log', false)).toBe(false);
    expect(m('build', true)).toBe(true);
    expect(m('src/build', true)).toBeNull();
    expect(m('build', false)).toBeNull();
    expect(m('docs/x.tmp', false)).toBe(true);
    expect(m('docs/a/b/x.tmp', false)).toBe(true);
    expect(m('web/node_modules', true)).toBe(true);
  });

  it('regroupe les dossiers dans l’aperçu', () => {
    const preview = previewIgnore(
      [
        { path: 'src/app.rs', tracked: true },
        { path: 'notes/suivi.log', tracked: true },
        { path: 'build/out.bin', tracked: false },
        { path: 'build/deep/more.bin', tracked: false },
        { path: 'trace.log', tracked: false },
        { path: 'garder.log', tracked: false },
      ],
      '*.log\n!garder.log\n/build/\n',
    );
    expect(preview.entries.map((e) => e.path)).toEqual(['build/', 'notes/suivi.log', 'trace.log']);
    expect(preview.entries[0].files).toBe(2);
    expect([preview.total, preview.tracked]).toEqual([3, 1]);
  });
});
