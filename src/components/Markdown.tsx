import { Fragment, useMemo, type ReactNode } from 'react';
import type { LinkRule } from '../lib/links';
import { openLink } from '../lib/openLink';
import { parseMarkdown, type Block, type Inline } from '../lib/markdown';
import { LinkedText } from './LinkedText';

/**
 * Texte Markdown d'une issue ou d'un commentaire (voir lib/markdown.ts) : rendu en
 * éléments React, sans HTML injecté. Les références « #123 » et les adresses du texte
 * deviennent des liens grâce aux règles du dépôt.
 */
export function Markdown({
  source,
  rules,
  base,
  onOpen,
  className,
  indentedCode = false,
}: {
  source: string;
  rules: LinkRule[];
  /** Adresse de la page (issue, commentaire) : les liens relatifs sont résolus par rapport à elle. */
  base?: string | null;
  /** Ouverture des références et adresses du texte (par défaut : navigateur). */
  onOpen?: (href: string) => void;
  className?: string;
  /** Lignes indentées en blocs de code (messages de commit, voir `MarkdownOptions`). */
  indentedCode?: boolean;
}) {
  // Astuce React : l'analyse ne refait son travail que si le texte ou la base change.
  const blocks = useMemo(
    () => parseMarkdown(source, base, { indentedCode }),
    [source, base, indentedCode],
  );
  const links: Links = { rules, onOpen };
  return (
    <div className={`markdown${className ? ` ${className}` : ''}`}>
      {blocks.map((b, i) => renderBlock(b, i, links))}
    </div>
  );
}

/** Règles de liens du texte et ouverture d'un lien. */
interface Links {
  rules: LinkRule[];
  onOpen?: (href: string) => void;
}

function renderBlock(block: Block, key: number, links: Links): ReactNode {
  switch (block.kind) {
    case 'heading': {
      const Tag = `h${Math.min(6, block.level + 2)}` as 'h3';
      return <Tag key={key}>{renderInline(block.content, links)}</Tag>;
    }
    case 'paragraph':
      return <p key={key}>{renderInline(block.content, links)}</p>;
    case 'code':
      return (
        <pre key={key} className="markdown-code">
          <code>{block.text}</code>
        </pre>
      );
    case 'quote':
      return (
        <blockquote key={key}>{block.blocks.map((b, i) => renderBlock(b, i, links))}</blockquote>
      );
    case 'rule':
      return <hr key={key} />;
    case 'list': {
      const items = block.items.map((item, i) => (
        <li key={i} className={item.checked !== null ? 'task' : undefined}>
          {item.checked !== null && (
            <input type="checkbox" checked={item.checked} readOnly tabIndex={-1} />
          )}
          {renderInline(item.content, links)}
        </li>
      ));
      return block.ordered ? (
        <ol key={key} start={block.start}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
  }
}

function renderInline(content: Inline[], links: Links): ReactNode {
  return content.map((node, i) => {
    switch (node.kind) {
      case 'text':
        // Les retours à la ligne d'un paragraphe sont gardés (comme sur GitHub).
        return (
          <Fragment key={i}>
            {node.text.split('\n').map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <LinkedText text={line} rules={links.rules} onOpen={links.onOpen} />
              </Fragment>
            ))}
          </Fragment>
        );
      case 'code':
        return <code key={i}>{node.text}</code>;
      case 'strong':
        return <strong key={i}>{renderInline(node.children, links)}</strong>;
      case 'em':
        return <em key={i}>{renderInline(node.children, links)}</em>;
      case 'del':
        return <del key={i}>{renderInline(node.children, links)}</del>;
      case 'link':
        return (
          <a
            key={i}
            className="text-link"
            href={node.href}
            title={node.href}
            onClick={(e) => {
              e.preventDefault();
              if (links.onOpen) links.onOpen(node.href);
              else void openLink(node.href);
            }}
          >
            {renderInline(node.children, { rules: [] })}
          </a>
        );
    }
  });
}
