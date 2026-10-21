import { describe, expect, it } from 'vitest';
import { fileIcon } from './fileIcons';

describe('fileIcon', () => {
  it('reconnaît les extensions, sans tenir compte de la casse', () => {
    expect(fileIcon('src/App.TSX')).toEqual({ kind: 'code', tone: 'cyan' });
    expect(fileIcon('Program.cs')).toEqual({ kind: 'code', tone: 'purple' });
    expect(fileIcon('public/logo.png').kind).toBe('image');
  });

  it('reconnaît les noms de fichiers connus', () => {
    expect(fileIcon('package.json').kind).toBe('package');
    expect(fileIcon('web/package-lock.json').kind).toBe('lock');
    expect(fileIcon('.gitignore').kind).toBe('git');
    expect(fileIcon('README.md')).toEqual(fileIcon('readme'));
    expect(fileIcon('.env.local').kind).toBe('key');
    expect(fileIcon('Dockerfile.dev')).toEqual(fileIcon('Dockerfile'));
  });

  it('distingue les tests et les déclarations TypeScript', () => {
    expect(fileIcon('src/lib/graph.test.ts')).toEqual({ kind: 'test', tone: 'blue' });
    expect(fileIcon('repo_test.go').kind).toBe('test');
    expect(fileIcon('vite-env.d.ts')).toEqual({ kind: 'code', tone: 'grey' });
  });

  it('se rabat sur une icône neutre', () => {
    expect(fileIcon('notes.inconnu')).toEqual({ kind: 'file', tone: 'grey' });
    expect(fileIcon('.bashrc')).toEqual({ kind: 'file', tone: 'grey' });
  });
});
