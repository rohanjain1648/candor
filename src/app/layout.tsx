import type { Metadata, Viewport } from 'next';
import { Archivo } from 'next/font/google';
import { Footer } from '@/components/Footer';
import { Header } from '@/components/Header';
import { RoomLoader } from '@/components/RoomLoader';
import './globals.css';

const archivo = Archivo({ subsets: ['latin'], axes: ['wdth'], variable: '--font-archivo', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Candor: a fitting room that shows how far to trust each try-on', template: '%s | Candor' },
  description:
    'Try clothes on with your own photo in seconds, and see a fidelity reading for every result: colour, pattern, your face, your pose. Built on the Clothsy AI try-on API.',
};

export const viewport: Viewport = { themeColor: '#e5e5e5', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={archivo.variable}>
      <body className="flex min-h-dvh flex-col antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2">
          Skip to content
        </a>
        <RoomLoader />
        <Header />
        <main id="main" className="flex-1">
          {children}
        </main>
        <Footer />
      </body>
    </html>
  );
}
