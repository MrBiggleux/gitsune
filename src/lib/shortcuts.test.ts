import { describe, expect, it } from 'vitest';
import { translate, type MessageKey } from '../i18n';
import { comboKeys, formatShortcut } from './shortcuts';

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
