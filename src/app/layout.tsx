import type { Metadata } from 'next';
import { Inter, Newsreader } from 'next/font/google';
import './globals.css';

const inter = Inter({ variable: '--font-inter', subsets: ['latin'] });
// Headings and the wordmark in a serif; tables and body text stay in Inter for legibility.
const serif = Newsreader({ variable: '--font-serif', subsets: ['latin'], weight: ['400', '500', '600'] });

export const metadata: Metadata = {
  title: 'Desk',
  description: 'A private investment research and portfolio desk.',
  // Added to a phone's Home Screen, the Desk opens as its own app (needed for notifications on iPhone).
  appleWebApp: { capable: true, title: 'Desk' },
  // Never indexed: the private Desk is one person's, and the demo's data is made up.
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en-GB" className={`${inter.variable} ${serif.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
