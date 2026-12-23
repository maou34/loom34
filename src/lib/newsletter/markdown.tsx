/**
 * Markdown saisi dans l'éditeur (même éditeur que les articles) → HTML d'e-mail.
 *
 * Un e-mail n'a pas de feuille de style fiable : chaque balise reçoit ses styles
 * inline. Le HTML brut éventuellement tapé dans le Markdown n'est pas interprété
 * (comportement par défaut de react-markdown) et les liens ne passent que s'ils
 * sont en http(s) ou mailto.
 */
import type { CSSProperties, ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

const FONT = "Figtree, Arial, Helvetica, sans-serif";
const LINK = "#A84D00";

export type TextStyle = { color: string; size: number };

const safeHref = (href?: string) => (href && /^(https?:\/\/|mailto:)/i.test(href.trim()) ? href.trim() : undefined);

function components({ color, size }: TextStyle): Components {
  const text: CSSProperties = { margin: "0 0 10px", fontFamily: FONT, fontSize: size, lineHeight: 1.55, color };
  const heading = (children: ReactNode, bigger: number) => (
    <p style={{ ...text, fontSize: size + bigger, fontWeight: 800, lineHeight: 1.25, margin: "4px 0 8px" }}>{children}</p>
  );
  return {
    p: ({ children }) => <p style={text}>{children}</p>,
    h1: ({ children }) => heading(children, 6),
    h2: ({ children }) => heading(children, 4),
    h3: ({ children }) => heading(children, 2),
    h4: ({ children }) => heading(children, 0),
    h5: ({ children }) => heading(children, 0),
    h6: ({ children }) => heading(children, 0),
    strong: ({ children }) => <strong style={{ fontWeight: 800 }}>{children}</strong>,
    em: ({ children }) => <em>{children}</em>,
    del: ({ children }) => <del>{children}</del>,
    a: ({ href, children }) => {
      const url = safeHref(href);
      return url ? (
        <a href={url} style={{ color: LINK, fontWeight: 700, textDecoration: "underline" }}>
          {children}
        </a>
      ) : (
        <span>{children}</span>
      );
    },
    ul: ({ children }) => <ul style={{ ...text, paddingLeft: 22 }}>{children}</ul>,
    ol: ({ children }) => <ol style={{ ...text, paddingLeft: 22 }}>{children}</ol>,
    li: ({ children }) => <li style={{ margin: "0 0 4px" }}>{children}</li>,
    blockquote: ({ children }) => (
      <div style={{ margin: "0 0 10px", padding: "4px 0 4px 14px", borderLeft: "4px solid #FEDD63", color }}>{children}</div>
    ),
    hr: () => <hr style={{ border: 0, borderTop: "1px solid #E9E4DD", margin: "16px 0" }} />,
    // Photo insérée depuis l'éditeur (adresse http(s) seulement), pleine largeur du bloc
    img: ({ src, alt }) => {
      const url = typeof src === "string" && /^https?:\/\//i.test(src.trim()) ? src.trim() : undefined;
      return url ? (
        <img
          src={url}
          alt={alt ?? ""}
          width={536}
          style={{ display: "block", width: "100%", maxWidth: 536, height: "auto", margin: "6px 0 12px", border: 0, borderRadius: 14 }}
        />
      ) : (
        <span>{alt}</span>
      );
    },
    // Pas de tableaux ni de code dans un texte de newsletter
    code: ({ children }) => <span>{children}</span>,
    pre: ({ children }) => <p style={text}>{children}</p>,
    table: ({ children }) => <div style={text}>{children}</div>,
  };
}

export function markdownToEmailHtml(markdown: string, style: TextStyle): string {
  if (!markdown.trim()) return "";
  return renderToStaticMarkup(
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components(style)}>
      {markdown}
    </ReactMarkdown>,
  );
}
