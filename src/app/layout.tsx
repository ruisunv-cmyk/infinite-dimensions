import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { IBM_Plex_Mono, Instrument_Serif, Manrope } from 'next/font/google';
import { ExperienceRoot } from '@/experience/ExperienceRoot';
import './globals.css';

const instrument = Instrument_Serif({
  subsets: ['latin'],
  weight: '400',
  style: ['normal', 'italic'],
  variable: '--font-instrument',
  display: 'swap',
});

const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-manrope',
  display: 'swap',
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'INFINITE DIMENSIONS',
    template: '%s — INFINITE DIMENSIONS',
  },
  description:
    'Beyond space. Beyond form. Beyond existence. An interactive digital universe in six worlds: The Void, Geometria, Fractal Worlds, Hyperspace, Temporal, and Beyond.',
  applicationName: 'Infinite Dimensions',
  keywords: [
    'interactive art',
    'digital universe',
    'WebGL',
    'Three.js',
    'generative art',
    'Infinite Dimensions',
  ],
  openGraph: {
    title: 'INFINITE DIMENSIONS',
    description:
      'An interactive digital universe in six worlds. Beyond space. Beyond form. Beyond existence.',
    type: 'website',
    siteName: 'Infinite Dimensions',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'INFINITE DIMENSIONS',
    description:
      'An interactive digital universe in six worlds. Beyond space. Beyond form. Beyond existence.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#050608',
  colorScheme: 'dark',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${instrument.variable} ${manrope.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: "document.documentElement.classList.add('js');",
          }}
        />
      </head>
      <body>
        <ExperienceRoot>{children}</ExperienceRoot>
      </body>
    </html>
  );
}
