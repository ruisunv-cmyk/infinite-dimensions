import type { Metadata } from 'next';
import { ReadingArticle } from '@/ui/ReadingArticle';

export const metadata: Metadata = {
  title: 'The Nexus',
  description:
    'Six monolith gates surround a still point. Orbit the amphitheatre, focus a gate, and enter one of six worlds.',
};

export default function NexusPage() {
  return (
    <ReadingArticle
      kicker="The Nexus · 00"
      title="The"
      italic="still point"
      thesis="Six passages surround the still point. Orbit, focus a gate, and enter."
      paragraphs={[
        'The Nexus is a circular amphitheatre of six monolith gates arranged around a central oculus. Each gate carries the colour and character of the world behind it, and each membrane brightens when you bring your attention to it.',
        'Drag to orbit the room. Scroll to move closer to the gates. Hover a gate — or focus one of the buttons below — to read its signal, then click to cross. In the full experience, the keys 1 to 6 enter the worlds directly.',
        'The centre holds a quiet ring of metal. It stays dim until every fragment has been recovered. When all six have been found, the ring ignites and a seventh passage opens: The Between, a place that belongs to none of the worlds and to all of them at once.',
      ]}
      links={[
        { href: '/worlds/void', label: '01 — The Void', note: 'The architecture of absence' },
        { href: '/worlds/geometria', label: '02 — Geometria', note: 'The order of light' },
        { href: '/worlds/fractal-worlds', label: '03 — Fractal Worlds', note: 'The recursion beneath form' },
        { href: '/worlds/hyperspace', label: '04 — Hyperspace', note: 'The shadow of a higher direction' },
        { href: '/worlds/temporal', label: '05 — Temporal', note: 'Time as a stratum' },
        { href: '/worlds/beyond', label: '06 — Beyond', note: 'The horizon that moves' },
      ]}
    />
  );
}
