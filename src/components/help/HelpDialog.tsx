import {
  ArrowDownUp,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Copy,
  FileSliders,
  SlidersHorizontal,
  GitBranch,
  GitCommitVertical,
  GitGraph,
  GitMerge,
  GitPullRequest,
  Keyboard,
  Lightbulb,
  Rocket,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  ShieldAlert,
  SquareTerminal,
  UserRound,
  Webhook,
  Workflow,
  type LucideIcon,
  FileClock,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useT } from '../../i18n';
import {
  fill,
  HELP_GROUPS,
  HELP_TOPICS,
  helpContent,
  searchTopics,
  TOPIC_GROUP,
  type HelpBlock,
  type HelpTopicId,
} from '../../help';
import { APP_VERSION } from '../../lib/releaseNotes';
import { SHORTCUTS, type ShortcutName } from '../../lib/shortcuts';
import { useHelp } from '../../store/help';
import { useSettings } from '../../store/settings';
import { ShortcutKeys } from '../ShortcutKeys';
import { Modal } from '../ui';
import { useShortcutNames } from './helpText';
import { Inline } from './Inline';
import { ReleaseNotes } from './ReleaseNotes';

const ICONS: Record<HelpTopicId, LucideIcon> = {
  start: Rocket,
  graph: GitGraph,
  changes: GitCommitVertical,
  branches: GitBranch,
  conflicts: GitMerge,
  history: FileClock,
  assistant: Sparkles,
  remotes: ArrowDownUp,
  accounts: UserRound,
  pullRequests: GitPullRequest,
  security: ShieldAlert,
  flow: Workflow,
  repoSettings: SlidersHorizontal,
  hooks: Webhook,
  ai: Bot,
  assist: Sparkles,
  files: FileSliders,
  tools: SquareTerminal,
  settings: Settings,
  shortcuts: Keyboard,
  releases: ScrollText,
};

/** Mise en forme d'un texte de l'aide : raccourcis du système, code, gras et liens. */
type Text = (value: string) => JSX.Element;

/**
 * Aide intégrée : sommaire avec recherche, une page par sujet. Après une mise à jour, elle
 * s'ouvre d'elle-même sur les notes de version (« nouveautés ») : le pied propose alors
 * « Fermer » (elles reviendront à la prochaine mise à jour) et « Fermer et ne plus montrer ».
 */
export function HelpDialog() {
  const open = useHelp((s) => s.open);
  const whatsNew = useHelp((s) => s.whatsNew);
  const close = useHelp((s) => s.close);
  const language = useSettings((s) => s.language);
  const content = helpContent(language);
  const shortcut = useShortcutNames();
  const t = useT();
  // Échap, croix, clic à côté : « Fermer » (jamais « ne plus montrer »). Astuce React : la
  // fonction est stable (`useCallback`), sinon la fenêtre réinstallerait son écouteur
  // d'Échap à chaque rendu ; et elle n'est pas `close` elle-même, qui recevrait l'évènement
  // du clic comme argument.
  const onClose = useCallback(() => close(false), [close]);
  const setTopic = useHelp((s) => s.setTopic);
  const text: Text = (value) => <Inline text={fill(value, shortcut)} onLink={setTopic} />;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={whatsNew ? content.whatsNew.title.replace('{version}', APP_VERSION) : content.title}
      icon={whatsNew ? <Sparkles size={18} /> : <BookOpen size={18} />}
      width={1000}
      className="help-dialog"
      resizable="help"
      footer={
        whatsNew ? (
          <>
            <span className="help-footer-hint">{text(content.whatsNew.hint)}</span>
            <button
              type="button"
              className="btn ghost"
              title={content.whatsNew.closeForeverTitle}
              onClick={() => close(true)}
            >
              {content.whatsNew.closeForever}
            </button>
            <button
              type="button"
              className="btn primary"
              autoFocus
              title={content.whatsNew.closeTitle}
              onClick={onClose}
            >
              {content.whatsNew.close}
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
        )
      }
    >
      <HelpBody text={text} autoFocusSearch={!whatsNew} />
    </Modal>
  );
}

/**
 * Sommaire et page. Astuce React : rendu comme contenu de la fenêtre, il est démonté à sa
 * fermeture ; la recherche repart donc de zéro à chaque ouverture (le sujet, lui, est gardé
 * dans le store).
 */
function HelpBody({ text, autoFocusSearch }: { text: Text; autoFocusSearch: boolean }) {
  const topic = useHelp((s) => s.topic);
  const setTopic = useHelp((s) => s.setTopic);
  const language = useSettings((s) => s.language);
  const content = helpContent(language);
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchTopics(content, query), [content, query]);
  const body = useRef<HTMLElement>(null);
  const page = content.topics[topic];
  const index = HELP_TOPICS.indexOf(topic);
  const previous = HELP_TOPICS[index - 1];
  const next = HELP_TOPICS[index + 1];

  // Nouveau sujet : retour en haut de la page. Astuce React : accolades obligatoires, un
  // effet ne doit renvoyer qu'une fonction de nettoyage.
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [topic]);

  return (
    <div className="help-layout">
      <nav className="help-nav">
        <label className="help-search">
          <Search size={14} />
          <input
            autoFocus={autoFocusSearch}
            value={query}
            placeholder={content.search}
            aria-label={content.search}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && results[0] && setTopic(results[0])}
          />
        </label>
        {results.length === 0 && <p className="help-empty">{content.noResults}</p>}
        {HELP_GROUPS.map((group) => {
          const ids = results.filter((id) => TOPIC_GROUP[id] === group);
          if (!ids.length) return null;
          return (
            <section key={group} className="help-nav-group">
              <h3>{content.groups[group]}</h3>
              {ids.map((id) => {
                const Icon = ICONS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    className={`help-topic${id === topic ? ' active' : ''}`}
                    aria-current={id === topic ? 'page' : undefined}
                    onClick={() => setTopic(id)}
                    title={content.topics[id].summary}
                  >
                    <Icon size={14} />
                    <span>{content.topics[id].title}</span>
                  </button>
                );
              })}
            </section>
          );
        })}
      </nav>

      <article className="help-body" ref={body}>
        {/* Astuce React : clé = sujet, la page est recréée (et son fondu rejoué) à chaque
            changement. */}
        <div className="help-page" key={topic}>
          <div className="help-eyebrow">{content.groups[TOPIC_GROUP[topic]]}</div>
          <h2>{page.title}</h2>
          <p className="lead">{text(page.summary)}</p>
          {page.blocks.map((block, i) => (
            <Block key={i} block={block} text={text} />
          ))}
          <footer className="help-pager">
            {previous && (
              <button type="button" className="btn ghost" onClick={() => setTopic(previous)}>
                <ArrowLeft size={14} />
                {content.topics[previous].title}
              </button>
            )}
            <span className="spacer" />
            {next && (
              <button type="button" className="btn ghost" onClick={() => setTopic(next)}>
                {content.topics[next].title}
                <ArrowRight size={14} />
              </button>
            )}
          </footer>
        </div>
      </article>
    </div>
  );
}

function Block({ block, text }: { block: HelpBlock; text: Text }) {
  switch (block.type) {
    case 'p':
      return <p>{text(block.text)}</p>;
    case 'h':
      return <h3>{text(block.text)}</h3>;
    case 'list':
      return (
        <ul>
          {block.items.map((item, i) => (
            <li key={i}>{text(item)}</li>
          ))}
        </ul>
      );
    case 'steps':
      return (
        <ol className="help-steps">
          {block.items.map((item, i) => (
            <li key={i}>{text(item)}</li>
          ))}
        </ol>
      );
    case 'tip':
      return (
        <aside className="help-tip">
          <Lightbulb size={15} />
          <div>{text(block.text)}</div>
        </aside>
      );
    case 'code':
      return <CodeBlock code={block.code} title={block.title} />;
    case 'table':
      return (
        <table className="help-table">
          <thead>
            <tr>
              {block.head.map((h) => (
                <th key={h}>{text(h)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{text(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      );
    case 'shortcuts':
      return <ShortcutTable text={text} />;
    case 'releases':
      return <ReleaseNotes />;
  }
}

/** Extrait à copier, avec retour visuel « Copié ». */
function CodeBlock({ code, title }: { code: string; title?: string }) {
  const language = useSettings((s) => s.language);
  const content = helpContent(language);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <figure className="help-code">
      <figcaption>
        <span>{title}</span>
        <button
          type="button"
          className={`help-copy${copied ? ' done' : ''}`}
          onClick={() => void navigator.clipboard?.writeText(code).then(() => setCopied(true))}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? content.copied : content.copy}
        </button>
      </figcaption>
      <pre>
        <code>{code}</code>
      </pre>
    </figure>
  );
}

/** Raccourcis de `lib/shortcuts.ts` (touches du système), puis les gestes de l'aide. */
function ShortcutTable({ text }: { text: Text }) {
  const language = useSettings((s) => s.language);
  const { shortcuts } = helpContent(language);
  const t = useT();
  return (
    <table className="help-table">
      <thead>
        <tr>
          <th>{shortcuts.head[0]}</th>
          <th>{shortcuts.head[1]}</th>
        </tr>
      </thead>
      <tbody>
        {(Object.keys(SHORTCUTS) as ShortcutName[]).map((name) => (
          <tr key={name}>
            <td>{t(`dialogs.settings.shortcut.${name}`)}</td>
            <td>
              <ShortcutKeys name={name} />
            </td>
          </tr>
        ))}
        {shortcuts.extra.map(([action, combo]) => (
          <tr key={action}>
            <td>{action}</td>
            <td>{text(combo)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
