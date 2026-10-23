import { useMemo } from 'react';
import { useT } from '../i18n';
import { openLink } from '../lib/openLink';
import { hostedRules, linkify, trackerRules, type LinkRule } from '../lib/links';
import { useRepos } from '../store/repos';
import { useSettings } from '../store/settings';

/**
 * Règles de liens d'un dépôt : automatiques (hébergeur du remote `origin`) et ajoutées dans
 * les réglages (selon leur portée : chemin du dépôt ou URL des remotes).
 */
export function useLinkRules(path: string): LinkRule[] {
  const remotes = useRepos((s) => s.repos[path]?.info?.remotes);
  const auto = useSettings((s) => s.autoIssueLinks);
  const trackers = useSettings((s) => s.issueTrackers);
  return useMemo(() => {
    const hosted =
      remotes?.find((r) => r.name === 'origin')?.hosted ?? remotes?.[0]?.hosted ?? null;
    const context = [path, ...(remotes ?? []).map((r) => r.url)];
    return [...trackerRules(trackers, context), ...(auto ? hostedRules(hosted) : [])];
  }, [path, remotes, auto, trackers]);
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
