/**
 * Langues de vérification orthographique : dictionnaires Hunspell embarqués (paquets
 * `dictionary-*`), chargés à la demande. Aucun service en ligne.
 */
export const SPELL_LANGUAGES = [
  { id: 'fr', name: 'Français', short: 'FR' },
  { id: 'en', name: 'English (US)', short: 'EN' },
  { id: 'en-gb', name: 'English (UK)', short: 'EN-GB' },
  { id: 'sr-latn', name: 'Srpski (latinica)', short: 'SR' },
  { id: 'de', name: 'Deutsch', short: 'DE' },
  { id: 'es', name: 'Español', short: 'ES' },
  { id: 'it', name: 'Italiano', short: 'IT' },
  { id: 'pt', name: 'Português', short: 'PT' },
] as const;

export type SpellLanguage = (typeof SPELL_LANGUAGES)[number]['id'];

export const isSpellLanguage = (id: string): id is SpellLanguage =>
  SPELL_LANGUAGES.some((l) => l.id === id);

export const spellLanguageInfo = (id: string) => SPELL_LANGUAGES.find((l) => l.id === id);

/** Langues vérifiées par défaut : celle de l'interface, plus l'anglais (messages mixtes). */
export function defaultSpellLanguages(uiLanguage: string): SpellLanguage[] {
  if (uiLanguage === 'fr') return ['fr', 'en'];
  if (uiLanguage === 'sr') return ['sr-latn', 'en'];
  return ['en'];
}
