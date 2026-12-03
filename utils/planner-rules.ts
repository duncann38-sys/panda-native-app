import type { Venue } from '@/data/venues';
import type { DiscoveryCategory } from '@/data/venue-categories';

export type PlannerRuleMode = 'morning' | 'lunch' | 'night';

export function plannerLocationQuery(location: string) {
  const normalized = location.trim().toLowerCase();
  if (!normalized || normalized === 'current location') return '';
  return normalized
    .replace(/\b(current location|plan|my|morning|lunch|night|breakfast|dinner|today|tonight)\b/g, ' ')
    .replace(/\b(in|near|around|at|within|for)\b/g, ' ')
    .replace(/[,.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function plannerLiveSearchQuery(mode: PlannerRuleMode, location: string) {
  const baseQuery = mode === 'morning'
    ? 'coffee shops, cafes, bakeries, breakfast and brunch'
    : mode === 'lunch'
      ? 'lunch restaurants and cafes'
      : 'dinner restaurants, cocktail bars, pubs and late-night venues';
  const area = plannerLocationQuery(location);
  return `${baseQuery}${area ? ` in ${area}` : ''}`.slice(0, 160);
}

const categoryText = (venue: Venue) =>
  `${venue.category} ${venue.type} ${venue.feature} ${venue.name}`.toLowerCase();

function plannerTags(venue: Venue) {
  if (venue.discoveryCategories?.length) return venue.discoveryCategories;
  if (venue.category === 'Coffee') return ['Coffee', 'Lunch'] as DiscoveryCategory[];
  if (venue.category === 'Pub') return ['Pubs', 'Bar', 'Drinks', 'Lunch', 'Dinner'] as DiscoveryCategory[];
  if (venue.category === 'Bar') return ['Bar', 'Drinks', 'Nightlife', 'Dinner'] as DiscoveryCategory[];
  return ['Lunch', 'Dinner'] as DiscoveryCategory[];
}

/** Planner only uses venues whose current Google opening status is confirmed open. */
export function plannerVenueIsOpen(venue: Venue) {
  return venue.openNow === true;
}

/** Match each stop to its intended meal or evening activity without broad fallback tags. */
export function plannerVenueMatchesStop(venue: Venue, mode: PlannerRuleMode, label: string) {
  const tags = new Set(plannerTags(venue));
  const text = categoryText(venue);
  const isCoffee = venue.category === 'Coffee' || tags.has('Coffee')
    || /\b(?:coffee|caf[eé]|bakery|bakeries)\b/.test(text);
  const isDining = venue.category === 'Restaurant' || venue.category === 'Pub'
    || /\b(?:restaurant|pub|gastropub)\b/.test(text);
  const isBarOrPub = venue.category === 'Bar' || venue.category === 'Pub'
    || /\b(?:bar|pub|cocktail|lounge|night ?club)\b/.test(text);

  if (mode === 'morning' && label === 'Coffee') return isCoffee;
  if (mode === 'morning' && label === 'Breakfast') {
    return tags.has('Breakfast') || tags.has('Brunch')
      || /\b(?:breakfast|brunch|bakery|bakeries)\b/.test(text);
  }
  if (mode === 'lunch' && label === 'Lunch') {
    return isDining && (tags.has('Lunch') || venue.category === 'Restaurant' || venue.category === 'Pub');
  }
  if (mode === 'lunch' && label === 'Coffee') return isCoffee;
  if (mode === 'night' && label === 'Dinner') return isDining && tags.has('Dinner');
  if (mode === 'night' && label === 'Drinks') return isBarOrPub && (tags.has('Drinks') || tags.has('Bar') || tags.has('Pubs'));
  if (mode === 'night' && label === 'Late night') {
    return isBarOrPub && (tags.has('Nightlife') || tags.has('Drinks') || tags.has('Bar') || tags.has('Pubs'));
  }
  return false;
}

export function plannerPriceLevel(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.min(4, Math.round(value)));
  const text = String(value ?? '').trim();
  const pounds = text.match(/£/g)?.length ?? 0;
  if (pounds) return Math.min(pounds, 4);
  const numeric = Number(text);
  return Number.isFinite(numeric) ? Math.max(0, Math.min(4, Math.round(numeric))) : 0;
}

export function plannerVenueWithinBudget(venue: Venue, maximum: string) {
  const level = plannerPriceLevel(venue.price);
  return level > 0 && level <= plannerPriceLevel(maximum);
}

export function comparePlannerVenues(first: Venue, second: Venue) {
  const priceOrder = plannerPriceLevel(second.price) - plannerPriceLevel(first.price);
  if (priceOrder) return priceOrder;
  const ratingOrder =
    Number(second.rating || 0) * Math.log(second.ratingCount + 10)
    - Number(first.rating || 0) * Math.log(first.ratingCount + 10);
  return ratingOrder || first.distanceMeters - second.distanceMeters;
}
