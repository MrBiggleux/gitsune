import { useMemo } from 'react';
import { useT } from '../i18n';
import { openLink } from '../lib/openLink';
import { hostedRules, linkify, trackerRules, type LinkRule } from '../lib/links';
import { jiraRules } from '../lib/jira';
import { useJira } from '../store/jira';
import { useRepos } from '../store/repos';
import { useSettings } from '../store/settings';
import { mainRemote } from '../lib/mainRemote';

/**
 * Règles de liens d'un dépôt : sites Jira, règles ajoutées dans les réglages (selon leur
 * portée : chemin du dépôt ou URL des remotes) et automatiques (hébergeur du remote principal).
 */
export function useLinkRules(path: string): LinkRule[] {
  const remotes = useRepos((s) => s.repos[path]?.info?.remotes);
  const auto = useSettings((s) => s.autoIssueLinks);
  const trackers = useSettings((s) => s.issueTrackers);
  const jiraSites = useJira((s) => s.sites);
  return useMemo(() => {
    const hosted = mainRemote(remotes ?? [])?.hosted ?? null;
    const context = [path, ...(remotes ?? []).map((r) => r.url)];
    // Sites Jira d'abord : à clé égale, leur pastille (titre, statut) l'emporte sur une
    // règle personnalisée qui ne ferait qu'un lien.
    return [
      ...jiraRules(jiraSites, context),
      ...trackerRules(trackers, context),
      ...(auto ? hostedRules(hosted) : []),
    ];
  }, [path, remotes, auto, trackers, jiraSites]);
}

/**
 * Texte avec ses adresses web et références de tickets cliquables (ouvertes dans le
 * navigateur, ou par `onOpen`). Astuce React : le découpage est mémorisé tant que le texte
 * et les règles ne changent pas.
 */
export function LinkedText({
  text,
  rules,
  onOpen,
}: {
  text: string;
  rules: LinkRule[];
  /** Ouverture d'un lien (par défaut : navigateur). */
  onOpen?: (href: string) => void;
}) {
  const t = useT();
  const segments = useMemo(() => linkify(text, rules), [text, rules]);
  return (
    <>
      {segments.map((segment, i) =>
        segment.href ? (
          <a
            key={i}
            className="text-link"
            href={segment.href}
            title={t('common.openLink', { href: segment.href })}
            onClick={(e) => {
              e.preventDefault();
              // Dans une ligne du graphe : pas de sélection du commit ni de checkout.
              e.stopPropagation();
              if (onOpen) onOpen(segment.href);
              else void openLink(segment.href);
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {segment.text}
          </a>
        ) : (
          segment.text
        ),
      )}
    </>
  );
}
