/**
 * Co-auteur IA d'un commit : la ligne `Co-authored-by: Nom <adresse>` (trailer Git, reconnu
 * par GitHub, GitLab et Azure DevOps) qui indique qu'un assistant a contribué au commit.
 * Fonctions pures, testées dans `coAuthors.test.ts`.
 */
import type { AiService } from './types';

export interface CoAuthor {
  /** `claude`, `copilot`, `cursor`, ou `custom:<Nom <adresse>>` (Réglages › Git). */
  id: string;
  /** Libellé de la liste. */
  label: string;
  name: string;
  email: string;
  /** Logo du fournisseur, s'il y en a un. */
  mark?: AiService;
}

/**
 * Assistants proposés d'office, avec l'identité qu'ils utilisent eux-mêmes dans leurs
 * commits (Claude Code, agent Copilot de GitHub, agent Cursor). Les autres (Codex,
 * Gemini…) s'ajoutent dans Réglages › Git, avec l'adresse voulue.
 */
export const AI_CO_AUTHORS: readonly CoAuthor[] = [
  {
    id: 'claude',
    label: 'Claude',
    name: 'Claude',
    email: 'noreply@anthropic.com',
    mark: 'anthropic',
  },
  {
    id: 'copilot',
    label: 'GitHub Copilot',
    name: 'Copilot',
    email: '175728472+Copilot@users.noreply.github.com',
    mark: 'copilot',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    name: 'Cursor Agent',
    email: 'cursoragent@cursor.com',
  },
];

/** « Nom <adresse> » (une ligne des réglages) ; `null` si la ligne n'a pas cette forme. */
export function parseCoAuthor(line: string): { name: string; email: string } | null {
  const match = /^\s*([^<>]+?)\s*<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/.exec(line);
  return match ? { name: match[1], email: match[2] } : null;
}

/** Co-auteurs proposés : ceux d'office, puis ceux des réglages (valides, sans doublon). */
export function coAuthorChoices(custom: readonly string[]): CoAuthor[] {
  const out: CoAuthor[] = [...AI_CO_AUTHORS];
  for (const line of custom) {
    const parsed = parseCoAuthor(line);
    if (!parsed) continue;
    const known = out.some((c) => c.email.toLowerCase() === parsed.email.toLowerCase());
    if (known) continue;
    out.push({ id: `custom:${line.trim()}`, label: parsed.name, ...parsed });
  }
  return out;
}

/** La ligne de trailer d'un co-auteur. */
export const coAuthorTrailer = (author: Pick<CoAuthor, 'name' | 'email'>) =>
  `Co-authored-by: ${author.name} <${author.email}>`;

const TRAILER_RE = /^[A-Za-z][\w-]*:\s/;

/**
 * Message avec la ligne `Co-authored-by` du co-auteur, à la fin : dans le bloc de trailers
 * s'il y en a déjà un (dernier paragraphe fait de lignes « Clé: valeur »), sinon après une
 * ligne vide. Rien ne change si ce co-auteur (même adresse) y figure déjà (amend…).
 */
export function withCoAuthor(message: string, author: Pick<CoAuthor, 'name' | 'email'>) {
  const text = message.trimEnd();
  const email = `<${author.email.toLowerCase()}>`;
  const already = text
    .split('\n')
    .some((l) => /^co-authored-by:/i.test(l.trim()) && l.toLowerCase().includes(email));
  if (already) return text;
  const trailer = coAuthorTrailer(author);
  const paragraphs = text.split(/\n\s*\n/);
  const last = paragraphs[paragraphs.length - 1].split('\n');
  // Le titre seul n'est jamais un bloc de trailers (« fix: … » ressemble à « Clé: valeur »).
  const inTrailers = paragraphs.length > 1 && last.every((l) => TRAILER_RE.test(l));
  return `${text}${inTrailers ? '\n' : '\n\n'}${trailer}`;
}
