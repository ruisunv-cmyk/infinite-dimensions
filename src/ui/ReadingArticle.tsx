import Link from 'next/link';
import type { ReactNode } from 'react';

interface ReadingLink {
  href: string;
  label: string;
  note?: string;
}

export function ReadingArticle({
  kicker,
  title,
  italic,
  thesis,
  paragraphs,
  links,
  children,
}: {
  kicker: string;
  title: string;
  italic?: string;
  thesis: string;
  paragraphs: string[];
  links?: ReadingLink[];
  children?: ReactNode;
}) {
  return (
    <article className="reading-article">
      <p className="kicker">{kicker}</p>
      <h1 className="reading-title">
        {title} {italic && <em>{italic}</em>}
      </h1>
      <p className="reading-thesis">{thesis}</p>
      <div className="reading-body">
        {paragraphs.map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
      {children}
      {links && links.length > 0 && (
        <nav className="reading-links" aria-label="Continue exploring">
          {links.map((link) => (
            <Link key={link.href} href={link.href} className="reading-link">
              <span>{link.label}</span>
              {link.note && <small>{link.note}</small>}
              <span aria-hidden="true">→</span>
            </Link>
          ))}
        </nav>
      )}
      <footer className="reading-foot mono">
        INFINITE DIMENSIONS · Reading Mode · Return to the experience using the button
        in the upper right.
      </footer>
    </article>
  );
}
