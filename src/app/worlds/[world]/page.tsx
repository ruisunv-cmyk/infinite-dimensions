import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  FRAGMENT_BY_WORLD,
} from '@/content/fragments';
import {
  WORLD_ORDER,
  WORLDS,
  isWorldId,
} from '@/content/worlds';
import { ReadingArticle } from '@/ui/ReadingArticle';

export const dynamicParams = false;

export function generateStaticParams() {
  return WORLD_ORDER.map((world) => ({ world }));
}

type WorldPageProps = {
  params: Promise<{ world: string }>;
};

export async function generateMetadata({ params }: WorldPageProps): Promise<Metadata> {
  const { world } = await params;
  if (!isWorldId(world)) return { title: 'Unknown world' };
  const meta = WORLDS[world];
  return {
    title: `${meta.name} — ${meta.epithet}`,
    description: meta.description,
  };
}

export default async function WorldPage({ params }: WorldPageProps) {
  const { world } = await params;
  if (!isWorldId(world)) notFound();

  const meta = WORLDS[world];
  const index = WORLD_ORDER.indexOf(world);
  const previous = WORLDS[WORLD_ORDER[(index + WORLD_ORDER.length - 1) % WORLD_ORDER.length]];
  const next = WORLDS[WORLD_ORDER[(index + 1) % WORLD_ORDER.length]];
  const fragment = FRAGMENT_BY_WORLD[world];

  return (
    <ReadingArticle
      kicker={`${meta.numeral} / 06 — ${meta.epithet}`}
      title={meta.name}
      thesis={meta.thesis}
      paragraphs={[meta.description, ...meta.essay]}
      links={[
        { href: previous.path, label: `${previous.numeral} — ${previous.name}`, note: previous.epithet },
        { href: next.path, label: `${next.numeral} — ${next.name}`, note: next.epithet },
        { href: '/nexus', label: 'The Nexus', note: 'All six passages around the still point' },
        { href: '/archive', label: 'The Archive', note: 'Recovered fragments and clues' },
      ]}
    >
      <p className="reading-note">
        <strong>Interaction</strong> — {meta.hint}
        <br />
        <strong>Sound</strong> — {meta.soundNote}
        <br />
        <strong>Fragment {String(fragment.index).padStart(2, '0')}</strong> — {fragment.hint}
      </p>
    </ReadingArticle>
  );
}
