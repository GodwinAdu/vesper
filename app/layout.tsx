import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Vesper',
  description: 'A quick, witty assistant that knows what is happening now, and shows where it read it.',
};
export const viewport: Viewport = { themeColor: '#0d0b1f', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
