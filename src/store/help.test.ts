import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseChangelog } from '../lib/releaseNotes';

/** Stockage en mémoire : les stores persistés (zustand `persist`) écrivent dans `localStorage`. */
function memoryStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, String(value)),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear(),
    // `Object.keys(localStorage)` : les clés enregistrées.
    ...Object.fromEntries(data),
  } as Storage;
}

const onboarding = (state: object) =>
  JSON.stringify({ state: { releaseNotes: true, ...state }, version: 1 });

/** Notes de la version installée (le CHANGELOG.md du dépôt peut n'avoir que son en-tête). */
const notes = () =>
  parseChangelog(
    `## 0.0.1 (2026-01-01)\n\n### ✨ Nouveautés\n\n* essai\n\n## ${__APP_VERSION__} (2026-10-23)\n\n### ✨ Nouveautés\n\n* aide intégrée\n`,
  );

/** Modules rechargés avec ce stockage (l'installation connue est lue au chargement). */
async function load(storage: Record<string, string>) {
  vi.resetModules();
  const local = memoryStorage(storage);
  // `persist` passe par `window.localStorage` ; la détection d'une ancienne installation, par
  // `localStorage`.
  vi.stubGlobal('localStorage', local);
  vi.stubGlobal('window', { localStorage: local });
  const { useHelp } = await import('./help');
  const { useOnboarding } = await import('./onboarding');
  const { APP_VERSION } = await import('../lib/releaseNotes');
  const greet = () => {
    if (useOnboarding.getState().greet(notes())) useHelp.getState().showWhatsNew();
  };
  return { useHelp, useOnboarding, APP_VERSION, greet };
}

describe('nouveautés au démarrage', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it('après une mise à jour : « Fermer » note la version, sans désactiver les suivantes', async () => {
    const { useHelp, useOnboarding, APP_VERSION, greet } = await load({
      'gitsune.onboarding': onboarding({ seenVersion: '0.0.1' }),
    });
    greet();
    expect(useHelp.getState()).toMatchObject({ open: true, topic: 'releases', whatsNew: true });
    expect(useOnboarding.getState().previousVersion).toBe('0.0.1');
    // Rien n'est noté à l'ouverture : un arrêt avant la lecture les remontrera.
    expect(useOnboarding.getState().seenVersion).toBe('0.0.1');
    useHelp.getState().close();
    expect(useHelp.getState()).toMatchObject({ open: false, whatsNew: false });
    expect(useOnboarding.getState()).toMatchObject({
      seenVersion: APP_VERSION,
      releaseNotes: true,
    });
    // Même version au démarrage suivant : rien.
    greet();
    expect(useHelp.getState().open).toBe(false);
  });

  it('« Fermer et ne plus montrer » : plus de nouveautés, réactivables', async () => {
    const { useHelp, useOnboarding, APP_VERSION, greet } = await load({
      'gitsune.onboarding': onboarding({ seenVersion: '0.0.1' }),
    });
    greet();
    useHelp.getState().close(true);
    expect(useOnboarding.getState()).toMatchObject({
      seenVersion: APP_VERSION,
      releaseNotes: false,
    });
    expect(JSON.parse(localStorage.getItem('gitsune.onboarding')!).state).toEqual({
      seenVersion: APP_VERSION,
      releaseNotes: false,
    });
    // Une mise à jour plus tard, désactivées : rien, mais la version est notée.
    useOnboarding.setState({ seenVersion: '0.0.1' });
    greet();
    expect(useHelp.getState().open).toBe(false);
    expect(useOnboarding.getState().seenVersion).toBe(APP_VERSION);
  });

  it('ouverte normalement (F1) : la fermer ne touche pas aux nouveautés', async () => {
    const { useHelp, useOnboarding } = await load({
      'gitsune.onboarding': onboarding({ seenVersion: '0.0.1', releaseNotes: true }),
    });
    useHelp.getState().show('releases');
    useHelp.getState().close(true);
    expect(useOnboarding.getState()).toMatchObject({ seenVersion: '0.0.1', releaseNotes: true });
  });

  it('nouvelle installation : rien, la version est notée ; ancienne installation : les nouveautés', async () => {
    const fresh = await load({});
    fresh.greet();
    expect(fresh.useHelp.getState().open).toBe(false);
    expect(fresh.useOnboarding.getState().seenVersion).toBe(fresh.APP_VERSION);

    const known = await load({ 'gitsune.settings': '{}' });
    known.greet();
    expect(known.useHelp.getState().whatsNew).toBe(true);
  });
});
