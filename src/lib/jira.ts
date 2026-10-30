/**
 * Connecteur Jira facultatif : les sites configurés repèrent eux-mêmes les clés de leurs
 * tickets (`PROJ-123`) dans les messages, comme une règle de lien personnalisée, et les
 * pastilles affichent ensuite le titre, le statut et la personne assignée (store jiraIssues).
 */
import type { LinkRule } from './links';
import type { JiraDeployment, JiraIssue, JiraSite } from './types';

/** Site Jira tel que l'interface le garde : le site, et où il s'applique. */
export interface JiraSiteSettings extends JiraSite {
  enabled: boolean;
  /** Clés de projets reconnues (`GSN`, `OPS`) ; vide : toute clé `ABC-123`. */
  projects: string[];
  /** Dépôts concernés : chemin ou URL de remote contenant ce texte (vide : tous). */
  scope: string;
  /** Un jeton est enregistré dans le trousseau (l'interface ne le voit jamais). */
  hasToken: boolean;
}

/** Les sites `*.atlassian.net` et `*.jira.com` sont hébergés par Atlassian (Cloud). */
export function guessDeployment(baseUrl: string): JiraDeployment {
  const host = baseUrl
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .split(/[/:?#]/)[0]
    .toLowerCase();
  return host.endsWith('.atlassian.net') || host.endsWith('.jira.com') ? 'cloud' : 'server';
}

/** `gsn, ops ;  Dev_2` → `['GSN', 'OPS', 'DEV_2']` (clés de projet valides seulement). */
export function parseProjects(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map((p) => p.trim().toUpperCase())
        .filter((p) => /^[A-Z][A-Z0-9_]*$/.test(p)),
    ),
  ];
}

/** Adresse du site sans `/` final (le moteur la valide). */
const base = (url: string) => url.trim().replace(/\/+$/, '');

/** Règles de lien des sites Jira actifs pour un dépôt (chemin, URL des remotes). */
export function jiraRules(sites: JiraSiteSettings[], context: string[]): LinkRule[] {
  return sites.flatMap((site) => {
    if (!site.enabled || !site.baseUrl.trim()) return [];
    const scope = site.scope.trim().toLowerCase();
    if (scope && !context.some((c) => c.toLowerCase().includes(scope))) return [];
    const projects = site.projects.length
      ? `(?:${site.projects.map((p) => p.replace(/[^A-Z0-9_]/g, '')).join('|')})`
      : '[A-Z][A-Z0-9_]+';
    return [
      {
        regex: new RegExp(`\\b(${projects}-\\d+)\\b`, 'g'),
        url: `${base(site.baseUrl)}/browse/$1`,
        name: site.name || 'Jira',
        custom: true,
        jiraSite: site.id,
      },
    ];
  });
}

/** Couleur d'un statut d'après sa catégorie Jira. */
export const statusTone = (category: string | undefined) =>
  category === 'done' ? 'done' : category === 'indeterminate' ? 'progress' : 'todo';

/** Ton d'une pastille : statut du ticket, ou inconnu (pas encore reçu, introuvable). */
export const jiraTone = (issue: JiraIssue | null | undefined) =>
  issue ? statusTone(issue.status?.category) : 'unknown';
