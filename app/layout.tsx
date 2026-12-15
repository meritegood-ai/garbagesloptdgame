import type { Metadata } from 'next';
import { Cinzel, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const cinzel = Cinzel({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Ironhorn Pass — 3D High-Fantasy Tower Defense',
  description:
    'Playable 3D High-Fantasy Tower Defense vertical slice with tower synergies, combo reactions, socketable runestones, balance telemetry, and downloadable Unity C# URP project scripts.',
  openGraph: {
    title: 'Ironhorn Pass — 3D High-Fantasy Tower Defense',
    description:
      'Playable 3D High-Fantasy Tower Defense vertical slice and Unity C# URP vertical slice package.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Ironhorn Pass — 3D High-Fantasy Tower Defense',
    description:
      'Playable 3D High-Fantasy Tower Defense vertical slice and Unity C# URP vertical slice package.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${cinzel.variable} ${jakarta.variable} ${jetbrains.variable}`}
    >
      <body
        suppressHydrationWarning
        className="bg-[#0d1016] text-stone-100 antialiased selection:bg-amber-500/30 selection:text-amber-100 overflow-hidden"
      >
        {children}
      </body>
    </html>
  );
}
