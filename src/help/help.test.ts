import { describe, expect, it } from 'vitest';
import { translate, type MessageKey } from '../i18n';
import { en } from './en';
import { fr } from './fr';
import {
  fill,
  HELP_GROUPS,
  HELP_TOPICS,
  helpContent,
  parseInline,
  searchTopics,
  TOPIC_GROUP,
} from './index';
import { sr } from './sr';
import { SHORTCUTS, shortcutText, type ShortcutName } from '../lib/shortcuts';

describe('aide intégrée', () => {
  it('fournit tous les sujets dans chaque langue, avec des liens et raccourcis valides', () => {
    for (const content of [fr, en, sr]) {
      for (const id of HELP_TOPICS) {
        const topic = content.topics[id];
        expect(topic.title, id).toBeTruthy();
        expect(topic.blocks.length, id).toBeGreaterThan(0);
        // Un lien [texte](#sujet) vers un sujet inconnu resterait du texte brut.
        const texts = JSON.stringify(topic.blocks);
        for (const [, target] of texts.matchAll(/\]\(#([\w-]+)\)/g)) {
          expect(HELP_TOPICS, `${id} → ${target}`).toContain(target);
        }
        // Mêmes blocs d'une langue à l'autre (la traduction ne perd rien).
        expect(
          topic.blocks.map((b) => b.type),
          id,
        ).toEqual(fr.topics[id].blocks.map((b) => b.type));
      }
      const all = JSON.stringify(content);
      for (const [, name] of all.matchAll(/\{key:(\w+)\}/g)) {
        expect([...Object.keys(SHORTCUTS), 'mod'], name).toContain(name);
      }
    }
    expect(helpContent('de')).toBe(fr);
    expect(helpContent('sr')).toBe(sr);
    // Le sommaire suit les groupes : l'ordre des sujets est celui des boutons « suivant ».
    const order = HELP_TOPICS.map((id) => HELP_GROUPS.indexOf(TOPIC_GROUP[id]));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('a un libellé traduit pour chaque raccourci nommé', () => {
    for (const language of ['fr', 'en', 'sr'])
      for (const name of Object.keys(SHORTCUTS) as ShortcutName[]) {
        const key = `dialogs.settings.shortcut.${name}` as MessageKey;
        expect(translate(language, key), `${language} ${name}`).not.toBe(key);
      }
    const t = (key: MessageKey) => translate('fr', key);
    expect(shortcutText('help', t, false)).toBe('F1');
    expect(shortcutText('help', t, true)).toBe('⌘⇧?');
    expect(shortcutText('moveTab', t, false)).toBe('Ctrl+Maj+Pg préc / Ctrl+Maj+Pg suiv');
  });

  it('remplace les raccourcis, pas les autres accolades', () => {
    const keys = (name: string) => ({ palette: 'Ctrl+K', mod: 'Ctrl' })[name];
    expect(fill('{key:palette} puis {key:mod} + clic', keys)).toBe('Ctrl+K puis Ctrl + clic');
    expect(fill('{key:inconnu} --cwd {path}', keys)).toBe('{key:inconnu} --cwd {path}');
  });

  it('cherche sans tenir compte des accents ni de la casse, titres en tête', () => {
    expect(searchTopics(fr, '')).toEqual([...HELP_TOPICS]);
    expect(searchTopics(fr, 'CONFLITS')[0]).toBe('conflicts');
    expect(searchTopics(fr, 'depot parametres')).toContain('repoSettings');
    expect(searchTopics(fr, 'squash')).toContain('branches');
    expect(searchTopics(en, 'large files')[0]).toBe('files');
    expect(searchTopics(sr, 'fajl')).toContain('files');
    expect(searchTopics(fr, 'zzz introuvable')).toEqual([]);
  });

  it('met en forme le code, le gras et les liens', () => {
    expect(parseInline('Voir **les hooks** `pre-push` et [les conflits](#conflicts).')).toEqual([
      { kind: 'text', text: 'Voir ' },
      { kind: 'bold', text: 'les hooks' },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'pre-push' },
      { kind: 'text', text: ' et ' },
      { kind: 'link', text: 'les conflits', topic: 'conflicts' },
      { kind: 'text', text: '.' },
    ]);
    expect(parseInline('[inconnu](#nulle-part)')).toEqual([
      { kind: 'text', text: '[inconnu](#nulle-part)' },
    ]);
  });
});
