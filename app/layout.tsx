import type { Metadata } from 'next';
import Link from 'next/link';
import { Inter, JetBrains_Mono } from 'next/font/google';
import { Guilloche } from '@/components/Guilloche';
import { Nav } from '@/components/Nav';
import { TailMark } from '@/components/TailMark';
import { TipAlign } from '@/components/TipAlign';
import { BrandLogo } from '@/components/bits';
import { getSnapshot } from '@/lib/server/snapshot';
import { fmtTime } from '@/lib/format';
import './globals.css';

const sans = Inter({ subsets: ['latin'], variable: '--font-inter' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains', weight: ['400', '500', '600'] });

export const metadata: Metadata = {
  title: 'Tail or Fade: proven wallets in tokenized US stocks on Solana',
  description: 'Which wallets are actually profitable on tokenized stocks, where they are positioned, and what following them costs after delay and slippage.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const snap = getSnapshot();
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body className="min-h-dvh">
        <header className="relative overflow-hidden border-b border-rule">
          <Guilloche className="pointer-events-none absolute inset-0 h-full w-full text-gecko/20" />
          <div className="relative mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-4 px-5 pb-4 pt-6">
            <Link href="/" className="flex items-center gap-2.5 no-underline">
              <TailMark className="shrink-0 text-gecko" />
              <span>
                <span className="block font-display text-3xl font-bold tracking-tight text-ink">
                  Tail <span className="text-engrave">or</span> Fade
                </span>
                <span className="eyebrow">Proven wallets · tokenized US stocks · Solana</span>
              </span>
            </Link>
            <div className="flex flex-col items-end gap-2">
              <span className="rounded-full border border-rule bg-card px-3 py-1 text-xs text-mute">
                Data as of <span className="num text-ink">{snap ? fmtTime(snap.generated_at) : 'n/a (no snapshot)'}</span>
              </span>
              <Nav />
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
        <TipAlign />
        <footer className="border-t border-rule">
          <div className="mx-auto grid max-w-6xl gap-2 px-5 py-6 text-xs text-mute sm:grid-cols-2">
            <div className="space-y-2">
              <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <span className="inline-flex items-center gap-2">Data provided by <BrandLogo brand="cg" height={20} /></span>
                <span className="inline-flex items-center gap-2">On-chain data provided by <BrandLogo brand="gt" height={20} /></span>
              </p>
              <p>
                Data as of <span className="num text-ink">{snap ? fmtTime(snap.generated_at) : 'n/a (no snapshot)'}</span>. Wallet pages refresh PnL and holdings live. LP data from Meteora, Raydium and Orca; swaps routed by Jupiter.
              </p>
            </div>
            <p className="sm:text-right">
              Not financial advice. Past wallet performance does not predict future results. Swaps are signed in your own wallet and can lose money.
              <br />
              Wallets are shown by address only.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
