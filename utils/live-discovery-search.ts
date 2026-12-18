import type { DiscoveryCategory } from '@/data/venue-categories';

export const LIVE_DISCOVERY_SEARCH_QUERIES: Record<DiscoveryCategory | 'All', string> = {
  All: 'restaurants bars cafes',
  Indian: 'indian restaurants',
  Italian: 'italian restaurants',
  Chinese: 'chinese restaurants',
  Spanish: 'spanish tapas',
  French: 'french restaurants',
  British: 'modern british restaurants',
  Japanese: 'japanese sushi',
  Mexican: 'mexican restaurants',
  Turkish: 'turkish restaurants',
  Pubs: 'pubs gastropubs beer gardens pub food',
  American: 'american diner',
  Meat: 'steakhouses barbecue restaurants',
  Bar: 'bars cocktail bars',
  Lebanese: 'lebanese middle eastern',
  Thai: 'thai restaurants',
  Chicken: 'fried chicken',
  Pizza: 'pizza',
  Burgers: 'burger restaurants',
  Coffee: 'coffee shops cafe',
  Breakfast: 'breakfast',
  Brunch: 'brunch',
  Lunch: 'lunch',
  Bottomless: 'bottomless brunch',
  Dinner: 'dinner restaurants',
  Drinks: 'cocktail bars wine bars',
  Sports: 'sports bars showing football cricket darts and bowling',
  'Live Music': 'live music venues concert halls karaoke music bars',
  Nightlife: 'nightlife bars clubs dance halls karaoke',
  Shops: 'shops off licences supermarkets grocery stores',
  'Places of Interest': 'tourist attractions museums landmarks and art galleries',
};

export const LIVE_DISCOVERY_EXPANSION_RINGS_KM = [
  1.2, 2.4, 3.6, 4, 6, 8, 10, 12, 16, 20,
] as const;

export const LIVE_DISCOVERY_BATCH_SIZE = 20;
export const LIVE_DISCOVERY_MAX_PAGES_PER_BATCH = 4;

export type LiveSearchCursor = {
  pageToken?: string;
  ringIndex: number;
};

export function liveDiscoverySearchQuery(category: string): string {
  const query = LIVE_DISCOVERY_SEARCH_QUERIES[category as DiscoveryCategory | 'All'];
  return query ?? LIVE_DISCOVERY_SEARCH_QUERIES.All;
}

export function liveSearchRequest(cursor?: LiveSearchCursor): {
  pageToken?: string;
  expansionRingKm?: number;
} {
  if (!cursor) return {};
  if (cursor.pageToken) return { pageToken: cursor.pageToken };
  const expansionRingKm = LIVE_DISCOVERY_EXPANSION_RINGS_KM[cursor.ringIndex];
  return expansionRingKm === undefined ? {} : { expansionRingKm };
}

export function advanceLiveSearchCursor(
  cursor: LiveSearchCursor,
  nextPageToken?: string,
  usedExpansionRing = false,
): LiveSearchCursor | undefined {
  const ringIndex = cursor.ringIndex + (usedExpansionRing ? 1 : 0);
  if (nextPageToken) return { pageToken: nextPageToken, ringIndex };
  return ringIndex < LIVE_DISCOVERY_EXPANSION_RINGS_KM.length
    ? { ringIndex }
    : undefined;
}

export function hasMoreLiveSearch(cursor?: LiveSearchCursor): boolean {
  return Boolean(cursor && (cursor.pageToken || cursor.ringIndex < LIVE_DISCOVERY_EXPANSION_RINGS_KM.length));
}

export function shouldContinueLiveDiscoveryBatch(
  venueCount: number,
  pagesLoaded: number,
  cursor?: LiveSearchCursor,
): boolean {
  return venueCount < LIVE_DISCOVERY_BATCH_SIZE
    && pagesLoaded < LIVE_DISCOVERY_MAX_PAGES_PER_BATCH
    && hasMoreLiveSearch(cursor);
}
