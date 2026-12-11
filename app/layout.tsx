import type { Metadata } from 'next';
import Link from 'next/link';
import { Bricolage_Grotesque, IBM_Plex_Mono, Instrument_Sans } from 'next/font/google';
import { Guilloche } from '@/components/Guilloche';
import { getSnapshot } from '@/lib/server/snapshot';
import { fmtTime } from '@/lib/format';
import './globals.css';

const display = Bricolage_Grotesque({ subsets: ['latin'], variable: '--font-bricolage', weight: ['500', '700', '800'] });
const body = Instrument_Sans({ subsets: ['latin'], variable: '--font-instrument' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], variable: '--font-plex-mono', weight: ['400', '500', '600'] });

export const metadata: Metadata = {
  title: 'Follow or Fade: proven wallets in tokenized US stocks on Solana',
  description: 'Which wallets are actually profitable on tokenized stocks, where they are positioned, and what following them costs after delay and slippage.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const snap = getSnapshot();
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable}`}>
      <body className="min-h-dvh">
        <header className="relative overflow-hidden border-b border-rule">
          <Guilloche className="pointer-events-none absolute inset-0 h-full w-full text-engrave/25" />
          <div className="relative mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-4 px-5 pb-4 pt-6">
            <Link href="/" className="no-underline">
              <span className="block font-display text-3xl font-extrabold tracking-tight text-ink">
                Follow <span className="text-engrave">or</span> Fade
              </span>
              <span className="eyebrow">Proven wallets · tokenized US stocks · Solana</span>
            </Link>
            <nav className="flex gap-1 rounded-full border border-rule bg-card/90 p-1 text-sm">
              <Link className="rounded-full px-3 py-1.5 text-ink no-underline hover:bg-paper" href="/">Flows</Link>
              <Link className="rounded-full px-3 py-1.5 text-ink no-underline hover:bg-paper" href="/wallets">Traders</Link>
              <Link className="rounded-full px-3 py-1.5 text-ink no-underline hover:bg-paper" href="/lps">LPs</Link>
              <Link className="rounded-full px-3 py-1.5 text-ink no-underline hover:bg-paper" href="/method">Method</Link>
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-5 py-8">{children}</main>
        <footer className="border-t border-rule">
          <div className="mx-auto grid max-w-6xl gap-2 px-5 py-6 text-xs text-mute sm:grid-cols-2">
            <p>
              Data as of <span className="num text-ink">{snap ? fmtTime(snap.generated_at) : 'n/a (no snapshot)'}</span>. Wallet pages refresh PnL and holdings live.
              <br />
              Powered by <a href="https://www.coingecko.com/en/api/" target="_blank" rel="noreferrer">CoinGecko API</a>; LP data from Meteora; swaps routed by Jupiter.
            </p>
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
