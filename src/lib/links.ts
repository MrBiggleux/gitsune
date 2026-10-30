/**
 * Liens dans les textes (messages de commit, titres de PR) : adresses web et électroniques, et références
 * de tickets transformées en liens (« #123 », « AB#45 », « PROJ-678 »…) d'après des règles :
 * automatiques selon l'hébergeur du dépôt, ou ajoutées dans les réglages (Jira, Linear…).
 */
import type { HostedRepo } from './types';

/** Règle de suivi de tickets : motif (expression régulière) et modèle d'URL ($1, $2…). */
export interface IssueTracker {
  id: string;
  name: string;
  pattern: string;
  url: string;
  enabled: boolean;
  /** Dépôts concernés : chemin ou URL de remote contenant ce texte (vide : tous). */
  scope: string;
}

export interface LinkRule {
  regex: RegExp;
  url: string;
  /** Règle ajoutée dans les réglages (Jira, Linear…), avec son nom. */
  name?: string;
  custom?: boolean;
  /** Règle d'un site Jira configuré (identifiant du site) : pastille enrichie. */
  jiraSite?: string;
}

/** Référence trouvée par une règle personnalisée (colonne « Issues » du graphe). */
export interface RuleMatch {
  /** Texte trouvé (« GSN-42 »). */
  text: string;
  url: string;
  /** Nom de la règle (« Jira »). */
  rule: string;
  /** Référence d'un site Jira configuré : titre, statut et assigné affichés. */
  jiraSite?: string;
}

export type Segment = { text: string; href?: undefined } | { text: string; href: string };

const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]}]/g;
/**
 * Adresse électronique (« Co-authored-by: Nom <nom@exemple.fr> »), ouverte en `mailto:`.
 * Pas une adresse SSH (`git@github.com:moi/depot`) : rien de collé à `:` ou `/` après.
 */
const EMAIL_RE =
  /(?<![\w.+%-])[\w.+%-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}(?![\w-]|[.:/]\w)/gi;

/** Règles automatiques d'après l'hébergeur du remote (GitHub, GitLab, Azure DevOps…). */
export function hostedRules(hosted: HostedRepo | null): LinkRule[] {
  if (!hosted) return [];
  const web = hosted.webUrl.replace(/\/$/, '');
  switch (hosted.provider) {
    case 'github':
      return [
        // owner/repo#12 : ticket d'un autre dépôt.
        { regex: /\b([\w.-]+\/[\w.-]+)#(\d+)\b/g, url: `https://${hosted.host}/$1/issues/$2` },
        { regex: /(?<![\w/&])(?:#|GH-)(\d+)\b/g, url: `${web}/issues/$1` },
      ];
    case 'gitlab':
      return [
        { regex: /(?<![\w/&])#(\d+)\b/g, url: `${web}/-/issues/$1` },
        { regex: /(?<![\w/&])!(\d+)\b/g, url: `${web}/-/merge_requests/$1` },
      ];
    case 'azure': {
      const project = hosted.project ?? hosted.name;
      const org = `https://${hosted.host === 'dev.azure.com' ? 'dev.azure.com' : hosted.host}/${hosted.owner}`;
      return [
        { regex: /\bAB#(\d+)\b/g, url: `${org}/${encodeURIComponent(project)}/_workitems/edit/$1` },
        { regex: /(?<![\w/&])!(\d+)\b/g, url: `${web}/pullrequest/$1` },
      ];
    }
    case 'bitbucket':
      return [{ regex: /(?<![\w/&])#(\d+)\b/g, url: `${web}/issues/$1` }];
    default:
      return [];
  }
}

/** Page web d'une branche chez l'hébergeur (`null` : serveur Git quelconque, sans page connue). */
export function branchWebUrl(hosted: HostedRepo, branch: string): string | null {
  const web = hosted.webUrl.replace(/\/$/, '');
  // Les `/` d'un nom de branche (feature/x) restent des séparateurs de chemin.
  const segments = branch.split('/').map(encodeURIComponent).join('/');
  switch (hosted.provider) {
    case 'github':
      return `${web}/tree/${segments}`;
    case 'gitlab':
      return `${web}/-/tree/${segments}`;
    case 'azure':
      return `${web}?version=GB${encodeURIComponent(branch)}`;
    case 'bitbucket':
      return `${web}/branch/${segments}`;
    default:
      return null;
  }
}

/**
 * Page de création d'une pull request chez l'hébergeur, de la branche `source` (déjà sur
 * ce dépôt) vers sa branche par défaut, que la page laisse changer. `null` : hébergeur sans
 * page connue.
 */
export function newPullRequestUrl(hosted: HostedRepo, source: string): string | null {
  const web = hosted.webUrl.replace(/\/$/, '');
  const encoded = encodeURIComponent(source);
  switch (hosted.provider) {
    case 'github':
      // Les `/` restent des séparateurs : `compare/feature/x` compare à la branche par défaut.
      return `${web}/compare/${source.split('/').map(encodeURIComponent).join('/')}?expand=1`;
    case 'gitlab':
      return `${web}/-/merge_requests/new?merge_request%5Bsource_branch%5D=${encoded}`;
    case 'azure':
      return `${web}/pullrequestcreate?sourceRef=${encoded}`;
    case 'bitbucket':
      return `${web}/pull-requests/new?source=${encoded}`;
    default:
      return null;
  }
}

/** Expression régulière d'une règle saisie dans les réglages (`null` : invalide). */
export function compileTracker(tracker: Pick<IssueTracker, 'pattern'>): RegExp | null {
  if (!tracker.pattern.trim()) return null;
  try {
    return new RegExp(tracker.pattern, 'g');
  } catch {
    return null;
  }
}

/** Règles personnalisées actives pour un dépôt (chemin, URL des remotes). */
export function trackerRules(trackers: IssueTracker[], context: string[]): LinkRule[] {
  return trackers.flatMap((tracker) => {
    if (!tracker.enabled || !tracker.url.trim()) return [];
    const scope = tracker.scope.trim().toLowerCase();
    if (scope && !context.some((c) => c.toLowerCase().includes(scope))) return [];
    const regex = compileTracker(tracker);
    return regex ? [{ regex, url: tracker.url, name: tracker.name, custom: true }] : [];
  });
}

/** URL d'une correspondance : $0 (tout), $1… (groupes), {0} et {1} acceptés aussi. */
const fill = (template: string, match: RegExpExecArray) =>
  template.replace(/\$(\d)|\{(\d)\}/g, (_, a: string, b: string) =>
    encodeURI(match[Number(a ?? b)] ?? ''),
  );

interface Found {
  start: number;
  end: number;
  href: string;
  /** Règle à l'origine du lien (absente : adresse web écrite telle quelle). */
  rule?: LinkRule;
}

/** Expression « globale » d'une règle (celles des réglages le sont déjà : réutilisées). */
const globalRegex = (regex: RegExp) =>
  regex.flags.includes('g') ? regex : new RegExp(regex.source, `${regex.flags}g`);

/** Liens d'un texte : adresses web d'abord, puis règles dans l'ordre (sans chevauchement). */
function findLinks(text: string, rules: LinkRule[]): Found[] {
  const found: Found[] = [];
  const take = (start: number, end: number, href: string, rule?: LinkRule) => {
    if (found.some((f) => start < f.end && end > f.start)) return;
    found.push({ start, end, href, rule });
  };
  for (const match of text.matchAll(URL_RE))
    take(match.index, match.index + match[0].length, match[0]);
  for (const match of text.matchAll(EMAIL_RE))
    take(match.index, match.index + match[0].length, `mailto:${match[0]}`);
  for (const rule of rules) {
    // Une même expression sert à toutes les lignes : `lastIndex` est remis à zéro avant le
    // parcours (et `exec` le remet à zéro en fin de texte).
    const regex = globalRegex(rule.regex);
    regex.lastIndex = 0;
    for (let match = regex.exec(text); match; match = regex.exec(text)) {
      if (match[0] === '') {
        regex.lastIndex++;
        continue;
      }
      take(match.index, match.index + match[0].length, fill(rule.url, match), rule);
    }
  }
  return found;
}

/** Le texte contient-il une référence d'une règle personnalisée ? (arrêt au premier trouvé) */
export function hasTrackerMatch(text: string, rules: LinkRule[]): boolean {
  for (const rule of rules) {
    if (!rule.custom) continue;
    const regex = globalRegex(rule.regex);
    regex.lastIndex = 0;
    const found = regex.test(text);
    regex.lastIndex = 0;
    if (found) return true;
  }
  return false;
}

/**
 * Références trouvées par les règles personnalisées, sans doublon. Les règles automatiques
 * de l'hébergeur sont laissées de côté : le moteur trouve déjà ces mentions (`#12`…).
 */
export function trackerMatches(text: string, rules: LinkRule[]): RuleMatch[] {
  if (!rules.some((r) => r.custom)) return [];
  const out: RuleMatch[] = [];
  for (const f of findLinks(text, rules).sort((a, b) => a.start - b.start)) {
    if (!f.rule?.custom || out.some((m) => m.url === f.href)) continue;
    out.push({
      text: text.slice(f.start, f.end),
      url: f.href,
      rule: f.rule.name ?? '',
      ...(f.rule.jiraSite && { jiraSite: f.rule.jiraSite }),
    });
  }
  return out;
}

/**
 * Découpe un texte en morceaux simples et en liens (adresses web d'abord, puis règles
 * dans l'ordre : en cas de chevauchement, la première correspondance l'emporte).
 */
export function linkify(text: string, rules: LinkRule[]): Segment[] {
  const found = findLinks(text, rules);
  found.sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let at = 0;
  for (const f of found) {
    if (f.start > at) out.push({ text: text.slice(at, f.start) });
    out.push({ text: text.slice(f.start, f.end), href: f.href });
    at = f.end;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** Règles prêtes à l'emploi, proposées dans les réglages. */
export const TRACKER_PRESETS: Omit<IssueTracker, 'id' | 'enabled' | 'scope'>[] = [
  {
    name: 'Jira',
    pattern: '\\b([A-Z][A-Z0-9]+-\\d+)\\b',
    url: 'https://votre-site.atlassian.net/browse/$1',
  },
  {
    name: 'Linear',
    pattern: '\\b([A-Z]{2,}-\\d+)\\b',
    url: 'https://linear.app/votre-equipe/issue/$1',
  },
  {
    name: 'YouTrack',
    pattern: '\\b([A-Z][A-Z0-9]+-\\d+)\\b',
    url: 'https://votre-site.youtrack.cloud/issue/$1',
  },
  {
    name: 'Redmine',
    pattern: '(?<![\\w/&])#(\\d+)\\b',
    url: 'https://redmine.exemple.fr/issues/$1',
  },
  {
    name: 'Azure Boards',
    pattern: '\\bAB#(\\d+)\\b',
    url: 'https://dev.azure.com/organisation/projet/_workitems/edit/$1',
  },
];
