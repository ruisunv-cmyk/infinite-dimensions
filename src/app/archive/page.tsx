import type { Metadata } from 'next';
import { ArchiveReadingList } from '@/ui/ArchiveReadingList';
import { ReadingArticle } from '@/ui/ReadingArticle';

export const metadata: Metadata = {
  title: 'The Archive',
  description:
    'Six fragments were left in six worlds. Recovered fragments remain here across visits.',
};

export default function ArchivePage() {
  return (
    <ReadingArticle
      kicker="Collection · The Archive"
      title="The"
      italic="Archive"
      thesis="Six fragments were left in six worlds. Each one is found by doing, not by arriving."
      paragraphs={[
        'Every world hides a single fragment. None of them is unlocked by waiting, by clicking through quickly, or by arriving at the right address. Each fragment answers to the world’s own interaction: collapsing a ring, aligning three marks, descending and holding, opening a projection, lingering in the past, or crossing a bridge of light.',
        'Recovered fragments are kept in this browser and remain here when you return. The fragments you have not yet found are listed below with their clues, so you can decide which world to revisit.',
      ]}
      links={[
        { href: '/nexus', label: 'The Nexus', note: 'Six passages around the still point' },
        { href: '/', label: 'Return to the Threshold', note: '00 — Where the universe begins' },
      ]}
    >
      <ArchiveReadingList />
    </ReadingArticle>
  );
}
