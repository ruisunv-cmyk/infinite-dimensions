import type { Fragment, WorldId } from '@/types/universe';

export const FRAGMENTS: Fragment[] = [
  {
    id: 'void',
    world: 'void',
    index: 1,
    title: 'The First Silence',
    body: 'Before form, there was not emptiness — there was attention. The Void is the moment before the first measurement, when everything that could exist is still equally near. What you heard was not absence. It was the room preparing itself for a question.',
    hint: 'Hold the ring until it becomes a horizon.',
  },
  {
    id: 'geometria',
    world: 'geometria',
    index: 2,
    title: 'The Measured Light',
    body: 'Every arch is a decision about where light is allowed to fall. Geometria does not imitate stone; it remembers why we began to stack it. Three marks, one seam, and a wall that was never as solid as it appeared.',
    hint: 'Rotate the three rings until their marks align with the seam.',
  },
  {
    id: 'fractal-worlds',
    world: 'fractal-worlds',
    index: 3,
    title: 'The Smaller Infinite',
    body: 'You looked for the end of the corridor and found another corridor, exact in its differences. The infinite is not large. It is patient. It repeats one honest rule until a world appears, then repeats it again inside the world.',
    hint: 'Descend to depth seven, then hold the fold.',
  },
  {
    id: 'hyperspace',
    world: 'hyperspace',
    index: 4,
    title: 'The Fourth Direction',
    body: 'A shadow cannot turn its face toward you, but it can tell you that its source has done so. What moved here was not the object. It was the angle between you and a direction your eyes were never issued.',
    hint: 'Open the projection fully, then hold the unfolding.',
  },
  {
    id: 'temporal',
    world: 'temporal',
    index: 5,
    title: 'The Borrowed Moment',
    body: 'The past is not behind you. It is a stratum you can stand inside if you are willing to stop moving. At seven minutes and thirteen seconds before now, something that was only an echo agreed to become solid.',
    hint: 'Travel to −07:13 and remain there.',
  },
  {
    id: 'beyond',
    world: 'beyond',
    index: 6,
    title: 'The Open Horizon',
    body: 'The last aperture does not lead away from the universe. It returns you to it with different eyes. There is no final edge — only a horizon that keeps its promise by moving when you do.',
    hint: 'Ascend until the fragments form the bridge, and cross.',
  },
];

export const FRAGMENT_BY_WORLD: Record<WorldId, Fragment> = Object.fromEntries(
  FRAGMENTS.map((fragment) => [fragment.world, fragment]),
) as Record<WorldId, Fragment>;

export const FRAGMENT_BY_ID: Record<string, Fragment> = Object.fromEntries(
  FRAGMENTS.map((fragment) => [fragment.id, fragment]),
);
