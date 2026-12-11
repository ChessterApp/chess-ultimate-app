'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { Coins, Gift } from 'lucide-react';
import { SLOTS, itemName, type ItemRow } from '@/lib/gamification/items';
import SectionSkeleton from '@/components/skeletons/SectionSkeleton';
import { shopItemsQuery } from '@/lib/cache/queries';
import { useQueryDef } from '@/lib/cache/useCachedQuery';
import { invalidateAfter } from '@/lib/cache/invalidation';
import { AchievementCelebration } from '@/components/gamification/CelebrationOverlay';

interface ShopItem extends ItemRow {
  owned: boolean;
  equipped: boolean;
  affordable: boolean;
}
interface ShopData {
  balance: number;
  slots: Record<string, ShopItem[]>;
  loadout: Record<string, string>;
}

const RARITY_RING: Record<string, string> = {
  common: 'ring-slate-300',
  rare: 'ring-identity-purple-300',
  epic: 'ring-identity-purple-500',
  legendary: 'ring-identity-purple-700',
};

export default function ShopPage() {
  const t = useTranslations('gamification');
  const locale = useLocale();
  const { data: view, isLoading } = useQueryDef(shopItemsQuery<ShopData>());
  const linked = view?.linked !== false;
  const data = view?.linked ? view.data : null;
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ id: string; kind: 'ok' | 'err' } | null>(null);
  const [unlocked, setUnlocked] = useState<ShopItem | null>(null);

  const buy = async (item: ShopItem) => {
    setBusy(item.id);
    try {
      const res = await fetch('/api/gamification/shop/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_id: item.id }),
      });
      const ok = res.status === 200;
      setFlash({ id: item.id, kind: ok ? 'ok' : 'err' });
      setTimeout(() => setFlash(null), 2000);
      if (ok) {
        setUnlocked(item); // item-unlock celebration (§6)
        await invalidateAfter('shopPurchase');
      }
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) return <SectionSkeleton variant="grid" />;

  if (!linked) {
    return (
      <div className="max-w-md mx-auto p-8 text-center">
        <h1 className="text-xl font-bold text-gray-900 mb-2">{t('notLinkedTitle')}</h1>
        <p className="text-gray-500">{t('notLinkedBody')}</p>
      </div>
    );
  }

  const slots = data?.slots ?? {};
  const orderedSlots = SLOTS.filter((s) => slots[s]?.length);

  return (
    <div className="max-w-[1080px] mx-auto p-6">
      {unlocked && (
        <AchievementCelebration
          name={itemName(unlocked, locale)}
          description={t(`shop.slots.${unlocked.slot}`)}
          icon={Gift}
          xpReward={0}
          onClose={() => setUnlocked(null)}
        />
      )}

      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t('shop.title')}</h1>
          <p className="text-sm text-gray-500">{t('shop.subtitle')}</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 rounded-full bg-brand-50 text-brand-700 px-4 py-2 font-semibold">
            <Coins className="h-4 w-4" aria-hidden />
            {data?.balance ?? 0}
          </div>
          <Link href="/avatar" className="rounded-lg bg-brand-600 text-white px-4 py-2 text-sm font-medium">
            {t('shop.customize')}
          </Link>
        </div>
      </div>

      {orderedSlots.map((slot) => (
        <section key={slot} className="mb-8">
          <h2 className="text-sm font-semibold text-gray-500 uppercase tracking-wide mb-3">
            {t(`shop.slots.${slot}`)}
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {slots[slot].map((item) => (
              <div
                key={item.id}
                className={`rounded-xl border border-gray-200 bg-white p-3 flex flex-col items-center ring-2 ${RARITY_RING[item.rarity] ?? 'ring-slate-200'}`}
              >
                {item.art_url && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.art_url} alt="" className="w-20 h-20 mb-2" />
                )}
                <div className="text-sm font-medium text-gray-900 text-center">
                  {itemName(item, locale)}
                </div>
                <div className="text-xs text-gray-400 mb-2 capitalize">
                  {t(`shop.rarity.${item.rarity}`)}
                </div>

                {item.owned ? (
                  item.equipped ? (
                    <span className="rounded-full bg-brand-100 text-brand-700 px-2 py-0.5 text-xs font-semibold">
                      ✓ {t('shop.equipped')}
                    </span>
                  ) : (
                    <span className="text-xs font-semibold text-green-600">✓ {t('shop.owned')}</span>
                  )
                ) : item.affordable ? (
                  <button
                    onClick={() => buy(item)}
                    disabled={busy === item.id}
                    className="flex w-full items-center justify-center gap-1 rounded-lg px-3 py-1.5 text-sm font-medium bg-brand-600 text-white"
                  >
                    {busy === item.id ? '…' : <><Coins className="h-3.5 w-3.5" aria-hidden />{`${item.price_coins} · ${t('shop.buy')}`}</>}
                  </button>
                ) : (
                  // Insufficient balance deep-links to the coin-purchase page (§10).
                  <Link
                    href="/coins"
                    className="w-full text-center rounded-lg px-3 py-1.5 text-sm font-medium bg-brand-100 text-brand-700 hover:bg-brand-200"
                  >
                    {t('shop.getCoins')}
                  </Link>
                )}
                {flash?.id === item.id && (
                  <span
                    className={`mt-1 text-xs ${flash.kind === 'ok' ? 'text-green-600' : 'text-red-500'}`}
                  >
                    {flash.kind === 'ok' ? t('shop.purchased') : t('shop.buyFailed')}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
