import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { useSettings } from '../../store/settings';
import type { SpellRequest, SpellResponse } from './protocol';
import { spellTokens, type SpellToken } from './tokenize';
import type { SpellLanguage } from './languages';

export type { SpellToken } from './tokenize';

/**
 * Client du worker d'orthographe : envoie les mots inconnus, garde les réponses en cache
 * (par combinaison de langues) et propose des suggestions.
 */
class SpellChecker {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, (response: SpellResponse) => void>();
  /** Langues (« fr+en ») → mot → correct ? */
  private cache = new Map<string, Map<string, boolean>>();

  private request(message: DistributiveOmit<SpellRequest, 'id'>): Promise<SpellResponse> {
    if (!this.worker) {
      this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (event: MessageEvent<SpellResponse>) => {
        this.pending.get(event.data.id)?.(event.data);
        this.pending.delete(event.data.id);
      };
    }
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.worker!.postMessage({ ...message, id });
    });
  }

  /** Mots mal orthographiés parmi `words`. */
  async check(langs: string[], words: string[]): Promise<Set<string>> {
    const key = langs.join('+');
    const known = this.cache.get(key) ?? new Map<string, boolean>();
    this.cache.set(key, known);
    const unknown = [...new Set(words)].filter((w) => !known.has(w));
    if (unknown.length) {
      const response = await this.request({ type: 'check', langs, words: unknown });
      if (response.type === 'check') {
        const wrong = new Set(response.wrong);
        for (const w of unknown) known.set(w, !wrong.has(w));
      }
    }
    return new Set(words.filter((w) => known.get(w) === false));
  }

  async suggest(langs: string[], word: string): Promise<string[]> {
    const response = await this.request({ type: 'suggest', langs, word });
    return response.type === 'suggest' ? response.suggestions : [];
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export const spellChecker = new SpellChecker();

/** Mots ignorés pour la session (« Ignorer » dans le menu d'un mot). */
export const useSpellIgnored = create<{
  words: ReadonlySet<string>;
  ignore: (w: string) => void;
}>()((set) => ({
  words: new Set(),
  ignore: (word) => set((s) => ({ words: new Set(s.words).add(word) })),
}));

/** Ajoute un mot au dictionnaire personnel (réglages, conservé). */
export function addToDictionary(word: string) {
  const { spellWords, set } = useSettings.getState();
  if (!spellWords.includes(word)) set({ spellWords: [...spellWords, word].sort() });
}

/**
 * Mots mal orthographiés de `text`, avec leur position. La vérification part après une
 * courte pause de frappe ; entre-temps, les mots déjà connus restent soulignés à leur
 * nouvelle place (le cache est indexé par mot, pas par position).
 */
export function useMisspellings(
  text: string,
  enabled = true,
  languages?: SpellLanguage[],
): SpellToken[] {
  const on = useSettings((s) => s.spellCheck) && enabled;
  const global = useSettings((s) => s.spellLanguages);
  // Langues propres au dépôt (paramètres › Messages), sinon celles des réglages.
  const langs = languages?.length ? languages : global;
  const personal = useSettings((s) => s.spellWords);
  const ignored = useSpellIgnored((s) => s.words);
  const tokens = useMemo(() => (on && langs.length ? spellTokens(text) : []), [text, on, langs]);
  const [wrong, setWrong] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!tokens.length) return;
    let alive = true;
    // Astuce React : la temporisation est annulée par le nettoyage de l'effet si le texte
    // change encore avant son déclenchement (anti-rebond sans bibliothèque).
    const timer = setTimeout(() => {
      void spellChecker
        .check(
          langs,
          tokens.map((t) => t.word),
        )
        .then((result) => alive && setWrong(result));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [tokens, langs]);

  return useMemo(() => {
    const own = new Set(personal.map((w) => w.toLowerCase()));
    return tokens.filter(
      (t) => wrong.has(t.word) && !ignored.has(t.word) && !own.has(t.word.toLowerCase()),
    );
  }, [tokens, wrong, ignored, personal]);
}
