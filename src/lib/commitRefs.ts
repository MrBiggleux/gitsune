/**
 * Références d'un commit pour la colonne « Issues » et le détail : mentions trouvées par le
 * moteur, plus celles des règles de liens personnalisées (Jira, Linear…). Module à part :
 * `issueMentions.ts` sert aussi au moteur de démo et doit rester sans dépendance (voir le
 * découpage du bundle dans vite.config.ts).
 */
import { fromUrl, localNumber, mentionUrl } from './issueMentions';
import { trackerMatches, type LinkRule, type RuleMatch } from './links';
import type { HostedRepo, IssueMention } from './types';

/**
 * Mention d'une adresse d'issue du dépôt courant (même hôte, même dépôt), ou `null`.
 * Sert aux règles personnalisées qui pointent vers le suivi de l'hébergeur du dépôt : leurs
 * références deviennent des mentions ordinaires (titre et état lus chez l'hébergeur).
 */
export function mentionFromUrl(url: string, hosted: HostedRepo | null): IssueMention | null {
  if (!hosted) return null;
  const host = url.split('://')[1]?.split('/')[0]?.toLowerCase();
  if (host !== hosted.host.toLowerCase()) return null;
  const parsed = fromUrl(url);
  if (!parsed) return null;
  const [number, repo, kind] = parsed;
  const mention: IssueMention = { number, repo, kind, closes: false };
  return localNumber(mention, hosted) === null ? null : { ...mention, repo: null };
}

/** Références d'un commit : mentions du moteur, plus celles des règles personnalisées. */
export interface CommitRefs {
  mentions: IssueMention[];
  /** Références d'un autre outil (Jira, Linear…) : un lien, sans titre ni état. */
  links: RuleMatch[];
}

const sameMention = (a: IssueMention, b: IssueMention, hosted: HostedRepo | null) => {
  const local = localNumber(a, hosted);
  return local !== null
    ? local === localNumber(b, hosted)
    : a.number === b.number && a.repo === b.repo && a.kind === b.kind;
};

/**
 * Ajoute aux mentions du moteur les références trouvées par les règles personnalisées dans
 * `text`, sans doublon : une règle qui vise le suivi du dépôt donne une mention (dédoublonnée
 * par numéro), une autre un lien (dédoublonné par adresse, et ignoré s'il désigne déjà une
 * mention).
 */
export function commitRefs(
  text: string,
  mentions: IssueMention[],
  rules: LinkRule[],
  hosted: HostedRepo | null,
): CommitRefs {
  const matches = trackerMatches(text, rules);
  if (!matches.length) return { mentions, links: [] };
  const all = [...mentions];
  const urls = new Set(all.map((m) => mentionUrl(m, hosted)).filter(Boolean));
  const links: RuleMatch[] = [];
  for (const match of matches) {
    if (urls.has(match.url)) continue;
    const mention = mentionFromUrl(match.url, hosted);
    if (mention) {
      if (!all.some((m) => sameMention(m, mention, hosted))) all.push(mention);
    } else if (!links.some((l) => l.url === match.url)) links.push(match);
  }
  return { mentions: all.length === mentions.length ? mentions : all, links };
}
