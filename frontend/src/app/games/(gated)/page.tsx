'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { ArrowRight, Layers, Puzzle, type LucideIcon } from 'lucide-react';

interface GameCard {
  href: string;
  titleKey: 'puzzles' | 'puzzleRush' | 'wheel' | 'tugOfWar' | 'cards';
  gradient: string;
  /** Poster art; cards without one show `Icon` on the `backdrop` colour. */
  poster?: string;
  Icon?: LucideIcon;
  backdrop?: string;
}

const games: GameCard[] = [
  {
    href: '/games/puzzlerush',
    poster: '/games/puzzle-rush-poster.webp',
    titleKey: 'puzzleRush',
    gradient: 'from-emerald-950/95 via-emerald-900/60',
  },
  {
    href: '/games/wheel',
    poster: '/games/wheel-poster.webp',
    titleKey: 'wheel',
    gradient: 'from-brand-950/95 via-brand-900/60',
  },
  {
    href: '/games/tug-of-war',
    poster: '/games/tug-of-war-poster.webp',
    titleKey: 'tugOfWar',
    gradient: 'from-orange-950/95 via-orange-900/60',
  },
  {
    href: '/cards',
    titleKey: 'cards',
    gradient: 'from-amber-950/95 via-amber-900/60',
    Icon: Layers,
    backdrop: 'bg-amber-700',
  },
  // Puzzles has no tab of its own — this card is its phone entry point.
  {
    href: '/puzzle',
    titleKey: 'puzzles',
    gradient: 'from-sky-950/95 via-sky-900/60',
    Icon: Puzzle,
    backdrop: 'bg-sky-700',
  },
];

export default function GamesPage() {
  const t = useTranslations('gamesHub');

  return (
    <div className="max-w-6xl mx-auto px-4 pt-2 pb-8 md:pt-8">
      <header data-ce-s2-hero="panel" className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">{t('title')}</h1>
        <p className="mt-1 text-gray-500 dark:text-gray-400">{t('subtitle')}</p>
      </header>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        {games.map((game) => (
          <Link
            key={game.href}
            href={game.href}
            // Full prefetch: a handful of cards, and the click then needs no server trip.
            prefetch={true}
            aria-label={t(`${game.titleKey}.title`)}
            data-ce-card
            className="group relative block aspect-[3/4] overflow-hidden rounded-2xl shadow-md border-2 border-brand-200 dark:border-brand-900/50 transition-all duration-200 hover:shadow-xl hover:-translate-y-1 hover:border-brand-400 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/60"
          >
            {game.poster ? (
              <Image
                src={game.poster}
                alt=""
                fill
                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                className="object-cover transition-transform duration-300 group-hover:scale-105"
                priority
              />
            ) : game.Icon ? (
              <div className={`absolute inset-0 flex items-start justify-center pt-[18%] ${game.backdrop} transition-transform duration-300 group-hover:scale-105`}>
                <game.Icon className="w-1/3 h-auto text-white/90" strokeWidth={1.5} aria-hidden="true" />
              </div>
            ) : null}
            <div className={`absolute inset-x-0 bottom-0 bg-gradient-to-t ${game.gradient} to-transparent pt-24 pb-5 px-5`}>
              <h2 className="text-2xl font-bold text-white drop-shadow">{t(`${game.titleKey}.title`)}</h2>
              <p className="mt-1 text-sm text-white/85 line-clamp-2">{t(`${game.titleKey}.description`)}</p>
              <span className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/95 text-gray-900 text-sm font-semibold transition-colors group-hover:bg-white">
                {t('play')}
                <ArrowRight className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
              </span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
