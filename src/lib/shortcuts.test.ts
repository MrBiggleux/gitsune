import { describe, expect, it } from 'vitest';
import { translate, type MessageKey } from '../i18n';
import { comboKeys, formatShortcut, isCompletionKey } from './shortcuts';

const fr = (key: MessageKey) => translate('fr', key);
const en = (key: MessageKey) => translate('en', key);

describe('raccourcis selon le système', () => {
  it('macOS : symboles, sans séparateur', () => {
    expect(formatShortcut({ mod: true, shift: true, key: 'o' }, fr, true)).toBe('⌘⇧O');
    expect(formatShortcut({ mod: true, key: 'Enter' }, fr, true)).toBe('⌘↩');
  });

  it('Windows et Linux : noms de touches traduits', () => {
    expect(formatShortcut({ mod: true, shift: true, key: 'O' }, fr, false)).toBe('Ctrl+Maj+O');
    expect(formatShortcut({ mod: true, shift: true, key: 'O' }, en, false)).toBe('Ctrl+Shift+O');
    expect(formatShortcut({ mod: true, key: 'Enter' }, fr, false)).toBe('Ctrl+Entrée');
    expect(comboKeys({ shift: true, key: 'Enter' }, en, false)).toEqual(['Shift', 'Enter']);
  });
});

describe('propositions de l’éditeur de code', () => {
  const key = (
    code: string,
    mods: Partial<Record<'ctrl' | 'meta' | 'alt' | 'shift', boolean>>,
  ) => ({
    code,
    ctrlKey: !!mods.ctrl,
    metaKey: !!mods.meta,
    altKey: !!mods.alt,
    shiftKey: !!mods.shift,
  });

  it('Ctrl+Espace sur tous les systèmes', () => {
    expect(isCompletionKey(key('Space', { ctrl: true }), false)).toBe(true);
    expect(isCompletionKey(key('Space', { ctrl: true }), true)).toBe(true);
  });

  it('⌥I sur macOS, d’après la touche physique (touche morte « ˆ »)', () => {
    expect(isCompletionKey(key('KeyI', { alt: true }), true)).toBe(true);
    expect(isCompletionKey(key('KeyI', { alt: true }), false)).toBe(false);
  });

  it('pas les autres combinaisons (Spotlight, Maj, ⌘I…)', () => {
    expect(isCompletionKey(key('Space', { meta: true }), true)).toBe(false);
    expect(isCompletionKey(key('Space', {}), true)).toBe(false);
    expect(isCompletionKey(key('Space', { ctrl: true, shift: true }), false)).toBe(false);
    expect(isCompletionKey(key('KeyI', { meta: true }), true)).toBe(false);
    expect(isCompletionKey(key('KeyI', { alt: true, shift: true }), true)).toBe(false);
  });
});
