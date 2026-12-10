import { describe, expect, it } from 'vitest';
import { mainRemote } from './mainRemote';

const remote = (name: string, hosted: boolean, primary = false) => ({
  name,
  hosted: hosted ? {} : null,
  primary,
});

describe('remote principal (pull requests, issues)', () => {
  it('origin s’il est hébergé, sinon le premier remote hébergé', () => {
    expect(mainRemote([remote('upstream', true), remote('origin', true)])?.name).toBe('origin');
    expect(mainRemote([remote('origin', false), remote('github', true)])?.name).toBe('github');
    expect(mainRemote([remote('local', false), remote('origin', false)])?.name).toBe('origin');
    expect(mainRemote([])).toBeUndefined();
  });

  it('le remote principal choisi passe avant origin, s’il est hébergé', () => {
    const azure = remote('origin', true);
    const github = remote('github', true, true);
    expect(mainRemote([azure, github])?.name).toBe('github');
    expect(mainRemote([azure, remote('local', false, true)])?.name).toBe('origin');
    expect(mainRemote([remote('a', false, true), remote('b', false)])?.name).toBe('a');
  });
});
