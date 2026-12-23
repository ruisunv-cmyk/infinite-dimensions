export const palette = {
  obsidian: '#050608',
  graphite: '#101216',
  graphiteRaised: '#1B1F26',
  silver: '#ECEAE4',
  silverMuted: '#A6AAB3',
  blue: '#6C8CA6',
  amethyst: '#7E6BB3',
  jade: '#A9C6B6',
  champagne: '#C9B58C',
} as const;

export const typeScale = {
  hero: 'clamp(3.6rem, 10.4vw, 10.5rem)',
  worldTitle: 'clamp(2.9rem, 6.4vw, 6.6rem)',
  section: 'clamp(2rem, 4vw, 3.6rem)',
  body: 'clamp(0.98rem, 1.1vw, 1.08rem)',
  label: '0.68rem',
} as const;

export const motion = {
  easeOutExpo: 'cubic-bezier(0.16, 1, 0.3, 1)',
  easeInOutArch: 'cubic-bezier(0.76, 0, 0.24, 1)',
  durations: {
    micro: 0.18,
    ui: 0.42,
    reveal: 0.9,
    transition: 1.65,
  },
} as const;
