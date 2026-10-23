/**
 * Découpage d'un message de commit en mots à vérifier. Tout ce qui ressemble à du code
 * est ignoré : `code`, blocs ```…```, URL, adresses, chemins, identifiants (camelCase,
 * snake_case, chiffres), préfixe Conventional Commits (`feat(ui):`), références de tickets
 * (#12, PROJ-42), SHA, sigles en capitales.
 */

export interface SpellToken {
  word: string;
  /** Position dans le texte (début inclus, fin exclue). */
  start: number;
  end: number;
}

/** Remplace une plage par des espaces (les positions des autres mots restent justes). */
const blank = (text: string, start: number, end: number) =>
  text.slice(0, start) + ' '.repeat(end - start) + text.slice(end);

/** Préfixe Conventional Commits en début de texte : `type(portée)!:`. */
const CONVENTIONAL = /^\s*[a-z]+(?:\([^)\n]*\))?!?:/i;
/** Code entre accents graves, sur une ligne, ou bloc ``` sur plusieurs. */
const CODE = /```[\s\S]*?(?:```|$)|`[^`\n]*`?/g;
/** Ponctuation qui entoure un morceau (parenthèses, guillemets, point final…). */
const EDGES = /^[([{"«“‘'<*_~]+|[)\]}"»”’'>.,;:!?…*_~]+$/g;
/** Mot : lettres, avec apostrophes et traits d'union internes (l'état, peut-être). */
const WORD = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;

/** Morceau (sans espace) à ignorer entièrement. */
function ignoredChunk(chunk: string): boolean {
  return (
    /^(?:[a-z][a-z0-9+.-]*:\/\/|www\.)/i.test(chunk) || // URL
    /\S@\S/.test(chunk) || // adresse, @mention…
    /^@/.test(chunk) ||
    /[/\\]/.test(chunk) || // chemin
    /[\p{L}\d]\.[\p{L}\d]/u.test(chunk) || // fichier.ext, a.b.c
    /\d/.test(chunk) || // version, SHA, #12, PROJ-42
    /[_=<>{}|$%^&]|::|\(\)|->|=>/.test(chunk) || // code
    /^#/.test(chunk)
  );
}

/** Mot à ignorer : identifiant ou sigle. */
function ignoredWord(word: string): boolean {
  if ([...word].length < 2) return true;
  // Sigles (API, HTTP, CI) et identifiants à majuscules internes (camelCase, iOS).
  if (word === word.toUpperCase() && word !== word.toLowerCase()) return true;
  return /\p{Ll}\p{Lu}/u.test(word);
}

export function spellTokens(text: string): SpellToken[] {
  let masked = text.replace(CODE, (m) => ' '.repeat(m.length));
  const prefix = CONVENTIONAL.exec(masked);
  if (prefix) masked = blank(masked, 0, prefix[0].length);

  const tokens: SpellToken[] = [];
  for (const chunk of masked.matchAll(/\S+/g)) {
    const raw = chunk[0];
    const core = raw.replace(EDGES, '');
    if (!core || ignoredChunk(core)) continue;
    for (const m of raw.matchAll(WORD)) {
      if (ignoredWord(m[0])) continue;
      const start = chunk.index + m.index;
      tokens.push({ word: m[0], start, end: start + m[0].length });
    }
  }
  return tokens;
}
