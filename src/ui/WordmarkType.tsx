'use client';

import { useMemo } from 'react';

/**
 * Custom geometric futuristic monoline typeface for the brand wordmark.
 * Cap height is 14 units on a strict orthogonal / 45°-chamfer grid, drawn with
 * uniform thin strokes and wide tracking (inspired by technical stencil cuts).
 */
const CAP_H = 14;
const STROKE = 1.02;
const WORD_TEXT = 'INFINITE DIMENSIONS';

type Glyph = {
  width: number;
  paths: string[];
};

const GLYPHS: Record<string, Glyph> = {
  I: { width: 1.6, paths: ['M0.8 0V14'] },
  N: { width: 9.2, paths: ['M0 14V0L9.2 14V0'] },
  F: { width: 8.4, paths: ['M0 14V0H8.4', 'M0 6.1H6.3'] },
  T: { width: 9.6, paths: ['M0 0H9.6', 'M4.8 0V14'] },
  E: { width: 8.2, paths: ['M8.2 0H0V14H8.2', 'M0 6.9H6.4'] },
  D: { width: 9.8, paths: ['M0 0H6.4L9.8 3.4V10.6L6.4 14H0Z'] },
  M: { width: 11, paths: ['M0 14V0L5.5 7.8L11 0V14'] },
  S: { width: 9.2, paths: ['M9.2 2.4L6.8 0H2.4L0 2.4V4.6L2.4 7H6.8L9.2 9.4V11.6L6.8 14H2.4L0 11.6'] },
  O: { width: 10, paths: ['M2.6 0H7.4L10 2.6V11.4L7.4 14H2.6L0 11.4V2.6Z'] },
};

function buildLayout(tracking: number, wordGap: number) {
  const placed: Array<{ char: string; glyph: Glyph; x: number }> = [];
  let x = 0;
  for (let i = 0; i < WORD_TEXT.length; i += 1) {
    const char = WORD_TEXT[i];
    if (char === ' ') {
      x += wordGap;
      continue;
    }
    const glyph = GLYPHS[char];
    if (!glyph) continue;
    placed.push({ char, glyph, x });
    const next = WORD_TEXT[i + 1];
    x += glyph.width + (next && next !== ' ' ? tracking : tracking * 0.4);
  }
  return { placed, width: x - tracking * 0.4 };
}

export function WordmarkType({ compact = false }: { compact?: boolean }) {
  const layout = useMemo(() => buildLayout(compact ? 2.8 : 4.5, compact ? 6.4 : 8.4), [compact]);
  const pad = STROKE / 2 + 0.3;
  const viewBox = `${-pad} ${-pad} ${layout.width + pad * 2} ${CAP_H + pad * 2}`;

  return (
    <svg
      className={compact ? 'wordmark-type wordmark-type-compact' : 'wordmark-type'}
      viewBox={viewBox}
      aria-hidden="true"
      focusable="false"
    >
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth={STROKE}
        strokeLinejoin="miter"
        strokeLinecap="butt"
        strokeMiterlimit={7}
      >
        {layout.placed.map((item, index) => (
          <g key={index} transform={`translate(${item.x.toFixed(2)} 0)`}>
            {item.glyph.paths.map((d, pi) => (
              <path key={pi} d={d} />
            ))}
          </g>
        ))}
      </g>
    </svg>
  );
}
