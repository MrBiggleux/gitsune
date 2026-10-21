/// <reference lib="webworker" />
/**
 * Vérificateur orthographique (Hunspell compilé en WebAssembly) dans un Web Worker : le
 * chargement d'un dictionnaire et les suggestions ne bloquent jamais l'interface.
 */
// Entrée CommonJS : la version ESM du paquet passe à son chargeur l'espace de noms du
// module Emscripten au lieu de sa fonction, ce qui échoue une fois empaqueté.
import { loadModule } from 'hunspell-asm/dist/cjs/index.js';
import type { Hunspell, HunspellFactory } from 'hunspell-asm';
import type { SpellRequest, SpellResponse } from './protocol';

// Fichiers des dictionnaires : copiés dans le build, récupérés seulement à la demande.
const FILES = import.meta.glob<string>('/node_modules/dictionary-*/index.{aff,dic}', {
  query: '?url',
  import: 'default',
});

let factory: Promise<HunspellFactory> | null = null;
const loaded = new Map<string, Promise<Hunspell | null>>();

async function bytes(lang: string, ext: 'aff' | 'dic') {
  const load = FILES[`/node_modules/dictionary-${lang}/index.${ext}`];
  if (!load) throw new Error(`dictionnaire absent : ${lang}`);
  const response = await fetch(await load());
  return new Uint8Array(await response.arrayBuffer());
}

function dictionary(lang: string): Promise<Hunspell | null> {
  let entry = loaded.get(lang);
  if (!entry) {
    entry = (async () => {
      try {
        factory ??= loadModule();
        const f = await factory;
        const [aff, dic] = await Promise.all([bytes(lang, 'aff'), bytes(lang, 'dic')]);
        const hunspell = f.create(
          f.mountBuffer(aff, `${lang}.aff`),
          f.mountBuffer(dic, `${lang}.dic`),
        );
        return hunspell;
      } catch (error) {
        console.warn('Orthographe :', error);
        return null;
      }
    })();
    loaded.set(lang, entry);
  }
  return entry;
}

const active = async (langs: string[]) =>
  (await Promise.all(langs.map(dictionary))).filter((h): h is Hunspell => h !== null);

/** Correct dans au moins une langue ; un mot composé l'est si chacune de ses parties l'est. */
function correct(dicts: Hunspell[], word: string): boolean {
  if (dicts.some((d) => d.spell(word))) return true;
  const parts = word.split('-');
  return parts.length > 1 && parts.every((p) => p.length < 2 || correct(dicts, p));
}

async function handle(request: SpellRequest): Promise<SpellResponse> {
  switch (request.type) {
    case 'check': {
      const dicts = await active(request.langs);
      // Aucun dictionnaire disponible : on ne souligne rien plutôt que tout.
      const wrong = dicts.length ? request.words.filter((w) => !correct(dicts, w)) : [];
      return { id: request.id, type: 'check', wrong };
    }
    case 'suggest': {
      const dicts = await active(request.langs);
      const seen = new Set<string>();
      // Suggestions de chaque langue, entrelacées (les meilleures de chacune d'abord).
      const lists = dicts.map((d) => d.suggest(request.word));
      for (let i = 0; seen.size < 8 && lists.some((l) => i < l.length); i++) {
        for (const list of lists) if (list[i]) seen.add(list[i]);
      }
      return { id: request.id, type: 'suggest', suggestions: [...seen].slice(0, 8) };
    }
  }
}

self.onmessage = (event: MessageEvent<SpellRequest>) => {
  void handle(event.data).then((response) => self.postMessage(response));
};
