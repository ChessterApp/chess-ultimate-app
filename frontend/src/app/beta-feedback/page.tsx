import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import BetaFeedbackForm from './BetaFeedbackForm';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('betaFeedbackPage');
  return { title: t('metaTitle'), description: t('metaDescription') };
}

/** Feedback URL for the Google Play closed test; must work signed-out. */
export default function BetaFeedbackPage() {
  return <BetaFeedbackForm />;
}
