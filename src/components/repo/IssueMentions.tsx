import {
  CircleCheck,
  CircleDot,
  ClipboardCheck,
  Copy,
  ExternalLink,
  GitMerge,
  Link2,
  GitPullRequest,
} from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT, type Translate } from '../../i18n';
import { useWorkItemLabel } from '../../lib/issues';
import type { RuleMatch } from '../../lib/links';
import { localNumber, mentionText, mentionUrl } from '../../lib/issueMentions';
import { openLink } from '../../lib/openLink';
import { openMention } from '../../lib/openMention';
import type { HostedRepo, IssueMention, IssueTitle } from '../../lib/types';
import { useIssueTitles } from '../../store/issueTitles';
import { notify } from '../../store/toasts';
import { openMenu } from '../Menu';
import { JiraCard, JiraIcon, JiraRow } from './JiraMentions';
import { jiraTone } from '../../lib/jira';
import { useLinkIssue } from '../../store/jiraIssues';
import { openOnLabel } from './issueTools';

/** Pastilles affichées au plus dans une ligne du graphe (les autres : « +n »). */
const MAX_CHIPS = 2;

/** Ce que l'on sait d'une mention : numéro chez l'hébergeur, titre (s'il est connu). */
function useMention(path: string, mention: IssueMention, hosted: HostedRepo | null) {
  const local = localNumber(mention, hosted);
  // Astuce React : le sélecteur ne lit qu'une case du cache. La pastille ne se re-rend que
  // si son propre titre change, pas à chaque titre reçu pour une autre ligne.
  const title = useIssueTitles((s) => (local === null ? undefined : s.known[path]?.[local]));
  useEffect(() => {
    if (local !== null && title === undefined) useIssueTitles.getState().request(path, [local]);
  }, [path, local, title]);
  return { local, title };
}

function linkMenu(e: React.MouseEvent, t: Translate, link: RuleMatch) {
  openMenu(e, [
    `#${link.rule ? `${link.rule} · ` : ''}${link.text}`,
    {
      label: t('issues.mentions.openLink'),
      icon: <ExternalLink size={15} />,
      onClick: () => void openLink(link.url),
    },
    {
      label: t('issues.mentions.copyRef'),
      icon: <Copy size={15} />,
      onClick: () => {
        void navigator.clipboard.writeText(link.text);
        notify.flash(t('repo.menus.copied'));
      },
    },
    {
      label: t('issues.mentions.copyLink'),
      icon: <Link2 size={15} />,
      onClick: () => {
        void navigator.clipboard.writeText(link.url);
        notify.flash(t('repo.menus.copied'));
      },
    },
  ]);
}

function mentionMenu(
  e: React.MouseEvent,
  t: Translate,
  mention: IssueMention,
  hosted: HostedRepo | null,
  local: number | null,
  title: IssueTitle | null | undefined,
) {
  const url = title?.url ?? mentionUrl(mention, hosted);
  const ref = mentionText(mention, local !== null);
  openMenu(e, [
    `#${title ? `${ref} · ${title.title}` : ref}`,
    ...(url
      ? [
          {
            label: openOnLabel(t, hosted),
            icon: <ExternalLink size={15} />,
            onClick: () => void openLink(url),
          },
        ]
      : []),
    {
      label: t('issues.mentions.copyRef'),
      icon: <Copy size={15} />,
      onClick: () => {
        void navigator.clipboard.writeText(ref);
        notify.flash(t('repo.menus.copied'));
      },
    },
  ]);
}

/** État affiché : ouverte, fermée, fusionnée (PR), ou inconnu (titre pas encore lu). */
const stateOf = (title: IssueTitle | null | undefined) => title?.state ?? 'unknown';

function StateIcon({
  title,
  azure,
  size,
}: {
  title: IssueTitle | null | undefined;
  azure: boolean;
  size: number;
}) {
  if (title?.pullRequest)
    return title.state === 'merged' ? <GitMerge size={size} /> : <GitPullRequest size={size} />;
  if (azure) return <ClipboardCheck size={size} />;
  return title?.state === 'closed' ? <CircleCheck size={size} /> : <CircleDot size={size} />;
}

/** Infobulle : référence, titre, état, « fermera ». */
function tooltip(
  t: Translate,
  mention: IssueMention,
  local: number | null,
  title: IssueTitle | null | undefined,
) {
  const ref = mentionText(mention, local !== null);
  const parts = [
    title
      ? `${ref} · ${title.title} (${t(`issues.mentions.states.${title.state}`)})`
      : title === null
        ? `${ref} · ${t('issues.mentions.notFound')}`
        : local === null && mention.repo
          ? `${ref} · ${t('issues.mentions.otherRepo', { repo: mention.repo })}`
          : ref,
  ];
  if (mention.closes) parts.push(t('issues.mentions.closesHint'));
  return parts.join('\n');
}

/** Carte affichée au survol d'une pastille (hors de la ligne : elle n'est pas rognée). */
function MentionCard({
  anchor,
  mention,
  local,
  title,
  azure,
}: {
  anchor: DOMRect;
  mention: IssueMention;
  local: number | null;
  title: IssueTitle | null | undefined;
  azure: boolean;
}) {
  const t = useT();
  const workItemLabel = useWorkItemLabel();
  const width = 300;
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
  const below = anchor.bottom + 6;
  const style =
    below + 110 > window.innerHeight
      ? { left, bottom: window.innerHeight - anchor.top + 6, width }
      : { left, top: below, width };
  return createPortal(
    <div className={`issue-hovercard ${stateOf(title)}`} style={style} role="tooltip">
      <div className="issue-hovercard-head">
        <StateIcon title={title} azure={azure} size={14} />
        <span className="mono">{mentionText(mention, local !== null)}</span>
        {title && <span>· {t(`issues.mentions.states.${title.state}`)}</span>}
        {title?.pullRequest && <span className="badge">{t('issues.mentions.pullRequest')}</span>}
        {title?.workItemType && <span className="badge">{workItemLabel(title.workItemType)}</span>}
      </div>
      <div className="issue-hovercard-title">
        {title
          ? title.title
          : title === null
            ? t('issues.mentions.notFound')
            : local === null && mention.repo
              ? t('issues.mentions.otherRepo', { repo: mention.repo })
              : t('issues.mentions.unknown')}
      </div>
      {mention.closes && (
        <div className="issue-hovercard-hint">{t('issues.mentions.closesHint')}</div>
      )}
    </div>,
    document.body,
  );
}

/** Carte d'une référence d'un autre outil : règle, texte, adresse. */
function LinkCard({ anchor, link }: { anchor: DOMRect; link: RuleMatch }) {
  const t = useT();
  const width = 300;
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
  const below = anchor.bottom + 6;
  const style =
    below + 90 > window.innerHeight
      ? { left, bottom: window.innerHeight - anchor.top + 6, width }
      : { left, top: below, width };
  return createPortal(
    <div className="issue-hovercard unknown" style={style} role="tooltip">
      <div className="issue-hovercard-head">
        <Link2 size={14} />
        <span className="mono">{link.text}</span>
        <span className="badge">{link.rule || t('issues.mentions.tracker')}</span>
      </div>
      <div className="issue-hovercard-url">{link.url}</div>
    </div>,
    document.body,
  );
}

/** Survol avec délai (comme les infobulles `data-tip`) : position de la pastille ou `null`. */
function useHover(delay = 350) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  // Pastille démontée pendant le délai (défilement) : pas de carte orpheline.
  useEffect(() => {
    const pending = timer;
    return () => {
      if (pending.current) clearTimeout(pending.current);
    };
  }, []);
  return {
    rect,
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      const target = e.currentTarget;
      clear();
      timer.current = setTimeout(() => setRect(target.getBoundingClientRect()), delay);
    },
    onMouseLeave: () => {
      clear();
      setRect(null);
    },
  };
}

const MentionChip = memo(function MentionChip({
  path,
  mention,
  hosted,
}: {
  path: string;
  mention: IssueMention;
  hosted: HostedRepo | null;
}) {
  const t = useT();
  const { local, title } = useMention(path, mention, hosted);
  const { rect, onMouseEnter, onMouseLeave } = useHover();
  const azure = hosted?.provider === 'azure' || mention.kind === 'azure';
  return (
    <button
      type="button"
      className={`issue-chip ${stateOf(title)}${local === null ? ' external' : ''}`}
      aria-label={tooltip(t, mention, local, title)}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={(e) => {
        // La ligne du graphe ne doit pas recevoir le clic (sélection du commit).
        e.stopPropagation();
        onMouseLeave();
        openMention(path, mention, hosted, local, title);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.stopPropagation();
        mentionMenu(e, t, mention, hosted, local, title);
      }}
    >
      <StateIcon title={title} azure={azure} size={11} />
      {mentionText(mention, local !== null)}
      {rect && (
        <MentionCard anchor={rect} mention={mention} local={local} title={title} azure={azure} />
      )}
    </button>
  );
});

/** Pastille d'une référence d'un site Jira configuré : statut en couleur, carte au survol. */
const JiraChip = memo(function JiraChip({ link }: { link: RuleMatch }) {
  const t = useT();
  const issue = useLinkIssue(link);
  const { rect, onMouseEnter, onMouseLeave } = useHover();
  return (
    <button
      type="button"
      className={`issue-chip rule-ref jira ${jiraTone(issue)}`}
      aria-label={issue ? `${link.text} · ${issue.summary}` : link.text}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={(e) => {
        e.stopPropagation();
        onMouseLeave();
        void openLink(issue?.url ?? link.url);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.stopPropagation();
        linkMenu(e, t, link);
      }}
    >
      <JiraIcon issue={issue} size={11} />
      <span>{link.text}</span>
      {rect && <JiraCard anchor={rect} link={link} issue={issue} />}
    </button>
  );
});

/** Pastille d'une référence trouvée par une règle personnalisée (Jira, Linear…). */
const LinkChip = memo(function LinkChip({ link }: { link: RuleMatch }) {
  const t = useT();
  const { rect, onMouseEnter, onMouseLeave } = useHover();
  if (link.jiraSite) return <JiraChip link={link} />;
  return (
    <button
      type="button"
      className="issue-chip external rule-ref"
      aria-label={`${link.text} · ${link.url}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={(e) => {
        e.stopPropagation();
        onMouseLeave();
        void openLink(link.url);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.stopPropagation();
        linkMenu(e, t, link);
      }}
    >
      <Link2 size={11} />
      <span>{link.text}</span>
      {rect && <LinkCard anchor={rect} link={link} />}
    </button>
  );
});

const NO_LINKS: RuleMatch[] = [];

/**
 * Colonne « Issues » d'une ligne du graphe : deux pastilles au plus (mentions de l'hébergeur
 * d'abord, puis références des règles personnalisées), puis « +n ».
 */
export const MentionChips = memo(function MentionChips({
  path,
  mentions,
  links = NO_LINKS,
  hosted,
}: {
  path: string;
  mentions: IssueMention[];
  links?: RuleMatch[];
  hosted: HostedRepo | null;
}) {
  const t = useT();
  const shown = mentions.slice(0, MAX_CHIPS);
  // Une seule pastille de règle (« PROJET-1234 » est plus long que « #12 ») : deux ne
  // tiendraient pas dans la colonne.
  const shownLinks = links.slice(0, shown.length < MAX_CHIPS ? 1 : 0);
  const rest = [
    ...mentions.slice(MAX_CHIPS).map((m) => mentionText(m, localNumber(m, hosted) !== null)),
    ...links.slice(shownLinks.length).map((l) => l.text),
  ];
  return (
    <>
      {shown.map((m) => (
        <MentionChip
          key={`${m.kind}:${m.repo ?? ''}#${m.number}`}
          path={path}
          mention={m}
          hosted={hosted}
        />
      ))}
      {shownLinks.map((l) => (
        <LinkChip key={l.url} link={l} />
      ))}
      {rest.length > 0 && (
        <span
          className="issue-chip-more"
          title={`${t('issues.mentions.more', { count: rest.length })} : ${rest.join(', ')}`}
        >
          +{rest.length}
        </span>
      )}
    </>
  );
});

/** Une ligne du détail d'un commit : état, référence, titre, « fermera ». */
function MentionRow({
  path,
  mention,
  hosted,
}: {
  path: string;
  mention: IssueMention;
  hosted: HostedRepo | null;
}) {
  const t = useT();
  const { local, title } = useMention(path, mention, hosted);
  const ref = mentionText(mention, local !== null);
  return (
    <button
      type="button"
      className={`issue-mention-row ${stateOf(title)}`}
      title={tooltip(t, mention, local, title)}
      onClick={() => openMention(path, mention, hosted, local, title)}
      onContextMenu={(e) => mentionMenu(e, t, mention, hosted, local, title)}
    >
      <span className="issue-mention-icon">
        <StateIcon
          title={title}
          azure={hosted?.provider === 'azure' || mention.kind === 'azure'}
          size={14}
        />
      </span>
      <span className="issue-mention-ref mono">{ref}</span>
      <span className="issue-mention-title">
        {title
          ? title.title
          : title === null
            ? t('issues.mentions.notFound')
            : local === null && mention.repo
              ? t('issues.mentions.otherRepo', { repo: mention.repo })
              : t('issues.mentions.unknown')}
      </span>
      {title?.pullRequest && <span className="badge">{t('issues.mentions.pullRequest')}</span>}
      {mention.closes && (
        <span className="badge accent" title={t('issues.mentions.closesHint')}>
          {t('issues.mentions.closes')}
        </span>
      )}
    </button>
  );
}

/** Une référence d'un autre outil dans le détail d'un commit : règle, texte, adresse. */
function LinkRow({ link }: { link: RuleMatch }) {
  const t = useT();
  if (link.jiraSite) return <JiraRow link={link} onMenu={(e) => linkMenu(e, t, link)} />;
  return (
    <button
      type="button"
      className="issue-mention-row unknown"
      title={link.url}
      onClick={() => void openLink(link.url)}
      onContextMenu={(e) => linkMenu(e, t, link)}
    >
      <span className="issue-mention-icon">
        <Link2 size={14} />
      </span>
      <span className="issue-mention-ref mono">{link.text}</span>
      <span className="issue-mention-title faint">{link.url}</span>
      <span className="badge">{link.rule || t('issues.mentions.tracker')}</span>
    </button>
  );
}

/** Section « Issues liées » du détail d'un commit. */
export function CommitMentions({
  path,
  mentions,
  links = NO_LINKS,
  hosted,
}: {
  path: string;
  mentions: IssueMention[];
  links?: RuleMatch[];
  hosted: HostedRepo | null;
}) {
  const t = useT();
  if (!mentions.length && !links.length) return null;
  return (
    <div className="details-issues">
      <div className="details-issues-head">{t('issues.mentions.linked')}</div>
      {mentions.map((m) => (
        <MentionRow
          key={`${m.kind}:${m.repo ?? ''}#${m.number}`}
          path={path}
          mention={m}
          hosted={hosted}
        />
      ))}
      {links.map((l) => (
        <LinkRow key={l.url} link={l} />
      ))}
    </div>
  );
}
