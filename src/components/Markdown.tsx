import { Fragment, useMemo, type ReactNode } from 'react';
import type { LinkRule } from '../lib/links';
import { openLink } from '../lib/openLink';
import { parseMarkdown, plainText, slugify, type Block, type Inline } from '../lib/markdown';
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
  document = false,
  renderImage,
  codeActions,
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
  /**
   * Document (README) : images, tableaux, HTML courant, liens relatifs (passés à `onOpen`),
   * vrais niveaux de titres avec un identifiant `md-<titre>` pour les ancres.
   */
  document?: boolean;
  /** Image d'un document (par défaut : adresse `https:` seulement, sinon son texte). */
  renderImage?: (src: string, alt: string, size?: ImageSize) => ReactNode;
  /** Boutons d'un bloc de code d'un document (copier, exécuter…). */
  codeActions?: (language: string, text: string) => ReactNode;
}) {
  // Astuce React : l'analyse ne refait son travail que si le texte ou la base change.
  const blocks = useMemo(
    () => parseMarkdown(source, base, { indentedCode, document }),
    [source, base, indentedCode, document],
  );
  // Identifiants des titres, uniques comme sur GitHub (`titre`, `titre-1`…).
  const slugs = new Map<string, number>();
  const links: Links = { rules, onOpen, document, renderImage, codeActions, slugs };
  return (
    <div className={`markdown${document ? ' document' : ''}${className ? ` ${className}` : ''}`}>
      {blocks.map((b, i) => renderBlock(b, i, links))}
    </div>
  );
}

/** Contexte du rendu : liens, images et blocs de code d'un document. */
interface Links {
  rules: LinkRule[];
  onOpen?: (href: string) => void;
  document?: boolean;
  renderImage?: (src: string, alt: string, size?: ImageSize) => ReactNode;
  codeActions?: (language: string, text: string) => ReactNode;
  slugs?: Map<string, number>;
}

/** Identifiant unique d'un titre (`md-` + titre, `-1`, `-2` pour les suivants). */
function headingId(content: Inline[], slugs: Map<string, number>) {
  const slug = slugify(plainText(content));
  const seen = slugs.get(slug) ?? 0;
  slugs.set(slug, seen + 1);
  return `md-${seen ? `${slug}-${seen}` : slug}`;
}

/** Taille demandée par le document (`<img width height>`). */
export interface ImageSize {
  width?: number;
  height?: number;
}

/** Image par défaut : seulement une adresse `https:` (pas de suivi par le référent). */
function defaultImage(src: string, alt: string, size?: ImageSize): ReactNode {
  return /^https:\/\//i.test(src) ? (
    <img
      className="markdown-image"
      src={src}
      alt={alt}
      width={size?.width}
      height={size?.height}
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  ) : (
    alt
  );
}

function renderBlock(block: Block, key: number, links: Links): ReactNode {
  switch (block.kind) {
    case 'heading': {
      if (links.document) {
        const Tag = `h${block.level}` as 'h1';
        return (
          <Tag key={key} id={headingId(block.content, links.slugs ?? new Map())}>
            {renderInline(block.content, links)}
          </Tag>
        );
      }
      const Tag = `h${Math.min(6, block.level + 2)}` as 'h3';
      return <Tag key={key}>{renderInline(block.content, links)}</Tag>;
    }
    case 'paragraph':
      return <p key={key}>{renderInline(block.content, links)}</p>;
    case 'code': {
      const actions = links.codeActions?.(block.language, block.text);
      const pre = (
        <pre key={key} className="markdown-code">
          <code>{block.text}</code>
        </pre>
      );
      return actions ? (
        <div key={key} className="markdown-code-wrap">
          {pre}
          <div className="markdown-code-actions">{actions}</div>
        </div>
      ) : (
        pre
      );
    }
    case 'table':
      return (
        <div key={key} className="markdown-table-wrap">
          <table className="markdown-table">
            <thead>
              <tr>
                {block.head.map((cell, i) => (
                  <th key={i} style={{ textAlign: block.align[i] ?? undefined }}>
                    {renderInline(cell, links)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, i) => (
                    <td key={i} style={{ textAlign: block.align[i] ?? undefined }}>
                      {renderInline(cell, links)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
        // Les retours à la ligne d'un paragraphe sont gardés (comme dans les commentaires
        // de GitHub) ; dans un document, seul un saut forcé (deux espaces, `<br>`) en est un,
        // les autres valent une espace (badges côte à côte, comme dans un README).
        return (
          <Fragment key={i}>
            {(links.document
              ? node.text.split(/ {2,}\n/).map((part) => part.replace(/\n/g, ' '))
              : node.text.split('\n')
            ).map((line, j) => (
              <Fragment key={j}>
                {j > 0 && <br />}
                <LinkedText text={line} rules={links.rules} onOpen={links.onOpen} />
              </Fragment>
            ))}
          </Fragment>
        );
      case 'code':
        return <code key={i}>{node.text}</code>;
      case 'image':
        return (
          <Fragment key={i}>
            {(links.renderImage ?? defaultImage)(node.src, node.alt, {
              width: node.width,
              height: node.height,
            })}
          </Fragment>
        );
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
            {renderInline(node.children, { ...links, rules: [] })}
          </a>
        );
    }
  });
}
