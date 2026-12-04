import type { Venue } from '@/data/venues';
import type { DiscoveryCategory } from '@/data/venue-categories';

export type PlannerRuleMode = 'morning' | 'lunch' | 'night';
export type PlannerMorningOption = 'on-the-go' | 'proper-brekkie';

export type PlannerServiceFacts = {
  servesBreakfast?: boolean | null;
  servesBrunch?: boolean | null;
  dineIn?: boolean | null;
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

export function plannerLiveSearchQueries(
  mode: PlannerRuleMode,
  location: string,
  _morningOption: PlannerMorningOption = 'on-the-go',
  _price = '££',
) {
  const queries = mode === 'morning'
    ? [
        'coffee shops, cafes and espresso bars',
        'bakeries serving coffee and grab-and-go breakfast',
        'sit-down breakfast cafes and all-day breakfast restaurants',
        'brunch restaurants and hotel breakfast restaurants',
      ]
    : mode === 'lunch'
      ? [
          'restaurants serving lunch',
          'pubs, bars and wine bars for afternoon drinks',
          'cafes and restaurants serving lunch',
        ]
      : [
          'restaurants serving dinner',
          'cocktail bars, wine bars and hotel bars',
          'nightclubs, late bars, swanky bars, exclusive bars and members clubs',
        ];
  const area = plannerLocationQuery(location);
  return queries.map((query) => `${query}${area ? ` in ${area}` : ''}`.slice(0, 160));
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

/** Discovery is a local fallback for typed areas, so unknown areas must match the venue text. */
export function plannerDiscoveryVenueMatchesArea(venue: Venue, requestedArea: string) {
  const area = plannerLocationQuery(requestedArea);
  if (!area) return true;
  const normalizedText = [
    venue.name,
    venue.neighborhood,
    venue.fullAddress,
  ].filter(Boolean).join(' ').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const knownArea = Object.keys(PLANNER_AREA_TERMS).find((name) => matchesAreaTerm(area, name));
  if (knownArea) {
    return PLANNER_AREA_TERMS[knownArea].some((term) => matchesAreaTerm(normalizedText, term));
  }
  return area.split(' ').filter(Boolean).every((term) => matchesAreaTerm(normalizedText, term));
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
  const venueType = `${venue.type} ${venue.feature}`.toLowerCase();
  const explicitDrinkType = /\b(?:pub|bar|wine bar|cocktail bar|lounge|night[_ -]?club|members?[_ -]?club|tavern|brewery|taproom)\b/.test(venueType);
  const restaurantType = /\b(?:tapas|restaurant|brasserie|bistro|pizzeria|steakhouse)\b/.test(venueType);
  const isDrinkVenue = (explicitDrinkType || tags.has('Bar') || tags.has('Drinks') || tags.has('Nightlife') || tags.has('Pubs'))
    && !restaurantType;
  const hasSitDownBreakfastType = /\b(?:restaurant|cafe|brunch|bistro|diner|pancake house|breakfast house)\b/.test(venueType);
  const quickServiceVenue = /\b(?:sandwich|meal takeaway|takeaway|fast food|fast casual|food truck|food cart|deli|bakery|coffee shop)\b/.test(text)
    || /\b(?:pret|starbucks|black sheep coffee)\b/.test(text);
  const servesBreakfast = serviceFacts.servesBreakfast === true || serviceFacts.servesBrunch === true
    || tags.has('Breakfast') || tags.has('Brunch');
  const quickBreakfast = /\b(?:sandwich|food truck|food cart|meal takeaway|fast food|deli|coffee kiosk|juice bar|smoothie|acai|porridge to go)\b/.test(text);
  const lunchVenue = isDining
    || /\b(?:fast casual|sandwich|meal takeaway|food court|food truck|deli|caf[eé]|restaurant)\b/.test(text);

  if (mode === 'morning' && label === 'Coffee') {
    return isCoffee || quickBreakfast;
  }
  if (mode === 'morning' && label === 'Breakfast') {
    return servesBreakfast && hasSitDownBreakfastType && !quickServiceVenue && serviceFacts.dineIn !== false;
  }
  if (mode === 'lunch' && label === 'Lunch') {
    return serviceFacts.servesLunch !== false && lunchVenue
      && (serviceFacts.servesLunch === true || tags.has('Lunch') || isDining);
  }
  if (mode === 'lunch' && label === 'Drinks') {
    return isDrinkVenue;
  }
  if (mode === 'night' && label === 'Dinner') return serviceFacts.servesDinner !== false && isDining;
  if (mode === 'night' && label === 'Drinks') return isDrinkVenue;
  if (mode === 'night' && label === 'Late night') {
    const nightlifeType = /\b(?:night[_ -]?club|members?[_ -]?club|late[_ -]?night|late bar|disco|dance[_ -]?club)\b/.test(venueType);
    return isDrinkVenue && (nightlifeType || tags.has('Nightlife'));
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

/** Retained for non-Planner callers; Planner searches never apply this budget filter. */
export function plannerVenueWithinBudget(venue: Venue, budget: string) {
  const maximum = budget === '£' ? 1 : budget === '££' ? 2 : budget === '£££' ? 3 : 0;
  const level = plannerPriceLevel(venue.price);
  return level > 0 && level <= maximum;
}

/** Retained for non-Planner callers; Planner uses every returned price level. */
export function filterPlannerCandidatesByPrice<T extends Venue>(venues: T[], budget: string) {
  return venues.filter((venue) => plannerVenueWithinBudget(venue, budget));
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

export function comparePlannerVenues(first: Venue, second: Venue) {
  const priceOrder = plannerPriceLevel(second.price) - plannerPriceLevel(first.price);
  if (priceOrder) return priceOrder;
  const ratingOrder =
    Number(second.rating || 0) * Math.log(second.ratingCount + 10)
    - Number(first.rating || 0) * Math.log(first.ratingCount + 10);
  return ratingOrder || first.distanceMeters - second.distanceMeters;
}

/** Main meals prefer premium value; follow-up stops stay nearest to the preceding venue. */
export function sortPlannerCandidates(
  venues: Venue[],
  mode: PlannerRuleMode,
  stopIndex: number,
  origin?: { latitude?: number; longitude?: number } | null,
) {
  return [...venues].sort((first, second) => {
    const firstDistance = origin ? plannerDistanceMeters(origin, first) : first.distanceMeters;
    const secondDistance = origin ? plannerDistanceMeters(origin, second) : second.distanceMeters;
    if (mode === 'morning' || stopIndex > 0) {
      return firstDistance - secondDistance || comparePlannerVenues(first, second);
    }
    return plannerPriceLevel(second.price) - plannerPriceLevel(first.price)
      || comparePlannerVenues(first, second)
      || firstDistance - secondDistance;
  });
}

/** Lists arrive nearest-first; Shuffle advances from that nearest pick. */
export function plannerShuffleCandidate<T>(candidates: T[], offset: number): T | null {
  if (!candidates.length) return null;
  const normalizedOffset = Number.isFinite(offset) ? Math.max(0, Math.trunc(offset)) : 0;
  return candidates[normalizedOffset % candidates.length] ?? null;
}
