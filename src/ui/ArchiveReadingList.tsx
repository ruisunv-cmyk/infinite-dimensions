'use client';

import Link from 'next/link';
import { FRAGMENTS } from '@/content/fragments';
import { WORLDS } from '@/content/worlds';
import { useDiscoveryStore } from '@/state/discoveryStore';

export function ArchiveReadingList() {
  const found = useDiscoveryStore((state) => state.found);

  return (
    <section className="reading-archive" aria-label="Recovered fragments">
      <h2>
        Recovered fragments <small>{found.length} / 6</small>
      </h2>
      {found.length === 0 ? (
        <p>
          No fragments have been recovered in this browser yet. Enter the experience,
          visit a world, and perform its interaction. Each world hides one fragment.
        </p>
      ) : (
        <div className="reading-archive-grid">
          {FRAGMENTS.filter((fragment) => found.includes(fragment.id)).map((fragment) => (
            <article key={fragment.id}>
              <p className="kicker">
                {String(fragment.index).padStart(2, '0')} · {WORLDS[fragment.world].name}
              </p>
              <h3>{fragment.title}</h3>
              <p>{fragment.body}</p>
            </article>
          ))}
        </div>
      )}
      {found.length < FRAGMENTS.length && (
        <div className="reading-links">
          {FRAGMENTS.filter((fragment) => !found.includes(fragment.id)).map((fragment) => (
            <Link key={fragment.id} href={WORLDS[fragment.world].path} className="reading-link">
              <span>
                Seek Fragment {String(fragment.index).padStart(2, '0')} in {WORLDS[fragment.world].name}
              </span>
              <small>{fragment.hint}</small>
              <span aria-hidden="true">→</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
