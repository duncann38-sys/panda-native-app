import type { Venue } from '@/data/venues';

type KnownDealRule = {
  pattern: RegExp;
  label: string;
};

const KNOWN_VENUE_DEALS: readonly KnownDealRule[] = [
  { pattern: /\bsimmons\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\bbe at one\b/i, label: '2-for-1 Happy Hour · Check times' },
  { pattern: /\bdirty martini\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\btequila mockingbird\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\btonight josephine\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\bblame gloria\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\bbarrio\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\bslug\s*(?:&|and)\s*lettuce\b/i, label: '2-for-1 Cocktails · Check times' },
  { pattern: /\ball bar one\b/i, label: 'Cocktail Deals · Check times' },
  { pattern: /\blas iguanas\b/i, label: '2-for-1 Cocktails · Check times' },
  { pattern: /\bturtle bay\b/i, label: '2-for-1 Happy Hour · Check times' },
  { pattern: /\brevoluci[oó]n de cuba\b|\brevolution\b.*\bbar\b|\brevolution\b/i, label: '2-for-1 Happy Hour · Check times' },
  { pattern: /\bthe cocktail club\b|\blondon cocktail club\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\bsalsa!\b|\bbar salsa\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\badventure bar\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\bpitcher\s*(?:&|and)\s*piano\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\bclapham grand\b|\binfernos\b/i, label: 'Drinks Deals · Check times' },
  { pattern: /\bsimmons bar\b/i, label: 'Happy Hour · Check times' },
  { pattern: /\bthe botanical\b|\barcher street\b|\bcallooh callay\b/i, label: 'Cocktail Offers · Check site' },
];

const EXPLICIT_DEAL_SIGNAL = /\b(?:happy\s*hour|2[\s-]*for[\s-]*1|two[\s-]*for[\s-]*one|half[\s-]*price|deals?|offers?|bottomless|set\s*menu)\b/i;

export function venueDealBadge(
  venue: Pick<Venue, 'name' | 'category' | 'feature' | 'dealLabel' | 'discoveryCategories'>,
): string | null {
  if (venue.category === 'Shop' || venue.category === 'Place of Interest') return null;

  const explicit = typeof venue.dealLabel === 'string' ? venue.dealLabel.trim() : '';
  if (explicit) return explicit;

  const feature = typeof venue.feature === 'string' ? venue.feature.trim() : '';
  if (feature && EXPLICIT_DEAL_SIGNAL.test(feature)) return feature;

  const name = (venue.name || '').trim();
  for (const rule of KNOWN_VENUE_DEALS) {
    if (rule.pattern.test(name)) return rule.label;
  }

  if (venue.discoveryCategories?.includes('Bottomless') || /\bbottomless\b/i.test(name)) {
    return 'Bottomless Brunch';
  }

  if (venue.discoveryCategories?.includes('Happy Hour & Deals')) {
    return 'Happy Hour & Deals · Check times';
  }

  return null;
}
