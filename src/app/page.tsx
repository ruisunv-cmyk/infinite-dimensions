import type { Metadata } from 'next';
import { ReadingArticle } from '@/ui/ReadingArticle';

export const metadata: Metadata = {
  title: 'Threshold',
  description:
    'A dark horizon, a seam of silver light, and a single ring holding its shape. Approach the seam and cross into the Nexus.',
};

export default function HomePage() {
  return (
    <ReadingArticle
      kicker="Threshold · Home"
      title="Infinite"
      italic="Dimensions"
      thesis="Beyond space. Beyond form. Beyond existence."
      paragraphs={[
        'INFINITE DIMENSIONS is an interactive digital universe built as a single continuous space. It begins at a threshold: an obsidian horizon, a seam of silver light, and a ring suspended above the dark like a held breath.',
        'Move your pointer to shift the air around the seam. Scroll or drag upward to approach. When you are ready, cross through the light into the Nexus, where six monolith gates wait around a still point.',
        'Each world is a complete spatial instrument with its own architecture, interaction, soundscape, and hidden fragment. Nothing in the universe is unlocked by waiting. Every discovery is the result of doing.',
        'This page is the Reading Mode of the Threshold. To see the full experience, return to it using the button in the upper right, or open the Nexus directly.',
      ]}
      links={[
        { href: '/nexus', label: 'The Nexus', note: 'Six passages around the still point' },
        { href: '/worlds/void', label: 'Begin with The Void', note: '01 — The architecture of absence' },
        { href: '/archive', label: 'The Archive', note: 'Recovered fragments and clues' },
      ]}
    />
  );
}
