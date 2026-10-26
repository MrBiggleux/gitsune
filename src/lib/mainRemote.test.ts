import { describe, expect, it } from 'vitest';
import { mainRemote } from './actions';

const remote = (name: string, hosted: boolean) => ({ name, hosted: hosted ? {} : null });

describe('remote principal (pull requests, issues)', () => {
  it('origin s’il est hébergé, sinon le premier remote hébergé', () => {
    expect(mainRemote([remote('upstream', true), remote('origin', true)])?.name).toBe('origin');
    expect(mainRemote([remote('origin', false), remote('github', true)])?.name).toBe('github');
    expect(mainRemote([remote('local', false), remote('origin', false)])?.name).toBe('origin');
    expect(mainRemote([])).toBeUndefined();
  });
});
