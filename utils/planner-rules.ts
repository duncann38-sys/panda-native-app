import type { Venue } from '@/data/venues';
import type { DiscoveryCategory } from '@/data/venue-categories';

export type PlannerRuleMode = 'morning' | 'lunch' | 'night';
export type PlannerMorningOption = 'on-the-go' | 'proper-brekkie';

export type PlannerServiceFacts = {
  servesBreakfast?: boolean | null;
  servesBrunch?: boolean | null;
  servesLunch?: boolean | null;
  servesDinner?: boolean | null;
  servesCocktails?: boolean | null;
};

export function getDefaultPlannerMorningOption(now = new Date()): PlannerMorningOption {
  const weekday = now.getDay() >= 1 && now.getDay() <= 5;
  return weekday && now.getHours() < 10 ? 'on-the-go' : 'proper-brekkie';
}

export function plannerLocationQuery(location: string) {
  const normalized = location.trim().toLowerCase();
  if (!normalized || normalized === 'current location') return '';
  return normalized
    .replace(/^(?:plan\s+my\s+)?(?:morning|lunch|night|breakfast|dinner|today|tonight)?\s*/, '')
    .replace(/^(?:in|near|around|at|within|for)\s+/, '')
    .replace(/[,.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function plannerLiveSearchQuery(
  mode: PlannerRuleMode,
  location: string,
  morningOption: PlannerMorningOption = 'on-the-go',
) {
  const baseQuery = mode === 'morning'
    ? morningOption === 'on-the-go'
      ? 'grab and go breakfast, Pret and Starbucks, independent coffee shops, bakeries, breakfast sandwiches and food trucks'
      : 'sit down breakfast cafes, brunch restaurants and restaurants serving breakfast'
    : mode === 'lunch'
      ? 'casual lunch restaurants serving lunch, quality fast casual grab and go like Pret, walk in pubs and bars open for afternoon drinks'
      : 'upscale dinner restaurants, cocktail bars, wine bars, hotel bars, exclusive members bars, pubs, nightclubs and late night lounges';
  const area = plannerLocationQuery(location);
  return `${baseQuery}${area ? ` in ${area}` : ''}`.slice(0, 160);
}

const PLANNER_AREA_TERMS: Record<string, string[]> = {
  chelsea: ['chelsea', 'sw3', 'sw10'],
  battersea: ['battersea', 'sw11', 'sw8'],
  mayfair: ['mayfair', 'w1j', 'w1k', 'w1s'],
  soho: ['soho', 'w1d', 'w1f'],
  shoreditch: ['shoreditch', 'e1', 'ec2a'],
  kensington: ['kensington', 'w8', 'sw5', 'sw7'],
  camden: ['camden', 'nw1'],
  brixton: ['brixton', 'sw2', 'sw9'],
};

function matchesAreaTerm(text: string, term: string) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(text);
}

/** Keep every stop in the requested neighbourhood; never trust the device GPS for typed areas. */
export function plannerVenueMatchesArea(venue: Venue, requestedArea: string) {
  const area = plannerLocationQuery(requestedArea);
  if (!area) return true;
  const normalizedText = [
    venue.name,
    venue.neighborhood,
    venue.fullAddress,
  ].filter(Boolean).join(' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const knownArea = Object.keys(PLANNER_AREA_TERMS).find((name) => matchesAreaTerm(area, name));
  // The API geocodes and bounds-checks other typed areas before returning them.
  if (!knownArea) return true;
  const terms = PLANNER_AREA_TERMS[knownArea];
  return terms.some((term) => matchesAreaTerm(normalizedText, term));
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
export function plannerVenueMatchesStop(
  venue: Venue,
  mode: PlannerRuleMode,
  label: string,
  morningOption: PlannerMorningOption = 'on-the-go',
  serviceFacts: PlannerServiceFacts = {},
) {
  const tags = new Set(plannerTags(venue));
  const text = categoryText(venue);
  const isCoffee = venue.category === 'Coffee' || tags.has('Coffee')
    || /\b(?:coffee|caf[eé]|bakery|bakeries)\b/.test(text);
  const isDining = venue.category === 'Restaurant' || venue.category === 'Pub'
    || /\b(?:restaurant|pub|gastropub)\b/.test(text);
  const isBarOrPub = venue.category === 'Bar' || venue.category === 'Pub'
    || /\b(?:bar|pub|cocktail|lounge|night ?club)\b/.test(text);
  const servesBreakfast = serviceFacts.servesBreakfast === true || serviceFacts.servesBrunch === true;
  const quickBreakfast = /\b(?:coffee|caf[eé]|bakery|bakeries|breakfast|sandwich|food truck|food cart|meal takeaway|fast food)\b/.test(text);
  const lunchVenue = isDining
    || /\b(?:fast casual|sandwich|meal takeaway|food court|food truck|deli|caf[eé]|restaurant)\b/.test(text);

  if (mode === 'morning' && label === 'Coffee') {
    return isCoffee && (morningOption === 'on-the-go' || servesBreakfast);
  }
  if (mode === 'morning' && label === 'Breakfast') {
    if (morningOption === 'proper-brekkie') return servesBreakfast && (isDining || isCoffee);
    return tags.has('Breakfast') || tags.has('Brunch') || quickBreakfast;
  }
  if (mode === 'lunch' && label === 'Lunch') {
    return serviceFacts.servesLunch !== false && lunchVenue
      && (serviceFacts.servesLunch === true || tags.has('Lunch') || isDining);
  }
  if (mode === 'lunch' && label === 'Drinks') {
    return isBarOrPub && (tags.has('Drinks') || tags.has('Bar') || tags.has('Pubs'));
  }
  if (mode === 'night' && label === 'Dinner') return serviceFacts.servesDinner !== false && isDining;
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

/** A selected price button means that exact listed Google price tier. */
export function plannerVenueWithinBudget(venue: Pick<Venue, 'price'>, selectedPrice: string) {
  const level = plannerPriceLevel(venue.price);
  const selectedLevel = plannerPriceLevel(selectedPrice);
  return selectedLevel > 0 && level === selectedLevel;
}

export const PLANNER_CURRENT_LOCATION_RADIUS_METERS = 2500;

/** Keep current-location Planner results nearby using live venue and phone coordinates. */
export function plannerVenueWithinCurrentLocationRadius(
  venue: Pick<Venue, 'latitude' | 'longitude'>,
  origin?: { latitude: number; longitude: number } | null,
) {
  return plannerDistanceMeters(origin, venue) <= PLANNER_CURRENT_LOCATION_RADIUS_METERS;
}

export function plannerDistanceMeters(
  origin?: { latitude?: number; longitude?: number } | null,
  destination?: { latitude?: number; longitude?: number } | null,
) {
  if (
    !origin || !destination
    || typeof origin.latitude !== 'number' || !Number.isFinite(origin.latitude)
    || typeof origin.longitude !== 'number' || !Number.isFinite(origin.longitude)
    || typeof destination.latitude !== 'number' || !Number.isFinite(destination.latitude)
    || typeof destination.longitude !== 'number' || !Number.isFinite(destination.longitude)
  ) return Number.POSITIVE_INFINITY;
  const radians = (degrees: number) => degrees * (Math.PI / 180);
  const latitudeDelta = radians(destination.latitude - origin.latitude);
  const longitudeDelta = radians(destination.longitude - origin.longitude);
  const originLatitude = radians(origin.latitude);
  const destinationLatitude = radians(destination.latitude);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(originLatitude) * Math.cos(destinationLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

/** Apply the exact selected tier before Planner trims the candidate pool. */
export function filterPlannerCandidatesByPrice<T extends Pick<Venue, 'price'>>(
  venues: T[],
  selectedPrice: string,
): T[] {
  return venues.filter((venue) => plannerVenueWithinBudget(venue, selectedPrice));
}

export function comparePlannerVenues(first: Venue, second: Venue) {
  const priceOrder = plannerPriceLevel(second.price) - plannerPriceLevel(first.price);
  if (priceOrder) return priceOrder;
  const ratingOrder =
    Number(second.rating || 0) * Math.log(second.ratingCount + 10)
    - Number(first.rating || 0) * Math.log(first.ratingCount + 10);
  return ratingOrder || first.distanceMeters - second.distanceMeters;
}
