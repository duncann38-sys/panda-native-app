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
  Pubs: 'pubs inns pubs with rooms pub accommodation pubs with B&B rooms pubs offering bed and breakfast public houses traditional pubs gastropubs beer gardens taprooms breweries',
  Meat: 'steakhouses barbecue restaurants',
  Bar: 'bars cocktail bars',
  Thai: 'thai restaurants',
  Chicken: 'fried chicken',
  Pizza: 'pizza',
  Burgers: 'burger restaurants',
  Coffee: 'coffee shops cafe',
  Breakfast: 'breakfast',
  Brunch: 'brunch',
  Lunch: 'lunch',
  Bottomless: 'bottomless brunch',
  'Happy Hour & Deals': 'happy hour cocktail bars 2 for 1 drinks deals',
  Dinner: 'dinner restaurants',
  Drinks: 'cocktail bars wine bars',
  Sports: 'sports bars showing football cricket darts and bowling',
  Nightlife: 'nightlife bars clubs dance halls karaoke',
  Shops: 'off licence liquor store wine shop convenience store',
  Retail: 'fashion retail clothes shoes shopping',
  'Places of Interest': 'tourist attractions museums art galleries landmarks historical sites monuments parks',
};

export const LIVE_DISCOVERY_SUPPLEMENTAL_QUERIES: Partial<Record<DiscoveryCategory | 'All', readonly string[]>> = {
  'Happy Hour & Deals': [
    'happy hour bars pubs drinks offers',
    'bottomless brunch set menu deals restaurant',
  ],
  Shops: [
    'supermarket Tesco Express Sainsbury Local Co-op Waitrose M&S Food',
    'Costcutter SPAR One Stop Best-one Budgens Londis Nisa Bargain Booze',
    'petrol station shop gas station convenience store',
    'bakery',
  ],
};

export function liveDiscoverySupplementalQueries(category: string): readonly string[] {
  return LIVE_DISCOVERY_SUPPLEMENTAL_QUERIES[category as DiscoveryCategory | 'All'] ?? [];
}

export const LIVE_DISCOVERY_EXPANSION_RINGS_KM = [1.6, 3.5, 6.5, 11, 18] as const;
export const LIVE_DISCOVERY_RING_CENTER_COUNT = 6;
export const LIVE_DISCOVERY_INITIAL_BATCH_TARGET = 60;
export const LIVE_DISCOVERY_CATEGORY_LIMIT = 300;
export const LIVE_DISCOVERY_BATCH_SIZE = LIVE_DISCOVERY_CATEGORY_LIMIT;
// Two provider pages at most, then six centre searches for each WAP ring.
export const LIVE_DISCOVERY_MAX_PAGES_PER_BATCH =
  2 + LIVE_DISCOVERY_EXPANSION_RINGS_KM.length * LIVE_DISCOVERY_RING_CENTER_COUNT;

export type LiveSearchCursor = {
  pageToken?: string;
  ringIndex: number;
};

export function liveDiscoveryRingLocations(
  origin: { lat: number; lng: number },
  ringIndex: number,
): Array<{ lat: number; lng: number }> {
  const distanceKm = LIVE_DISCOVERY_EXPANSION_RINGS_KM[ringIndex];
  if (!Number.isFinite(distanceKm)) return [];

  const latitudeDelta = distanceKm / 111.32;
  const longitudeScale = Math.max(0.01, Math.abs(Math.cos(origin.lat * Math.PI / 180)));
  const longitudeDelta = distanceKm / (111.32 * longitudeScale);
  return Array.from({ length: LIVE_DISCOVERY_RING_CENTER_COUNT }, (_, index) => {
    const bearing = index * Math.PI / 3;
    return {
      lat: origin.lat + latitudeDelta * Math.sin(bearing),
      lng: origin.lng + longitudeDelta * Math.cos(bearing),
    };
  });
}

export function liveDiscoverySearchQuery(category: string): string {
  const query = LIVE_DISCOVERY_SEARCH_QUERIES[category as DiscoveryCategory | 'All'];
  return query ?? LIVE_DISCOVERY_SEARCH_QUERIES.All;
}

export function liveSearchRequest(cursor?: LiveSearchCursor): {
  pageToken?: string;
} {
  return cursor?.pageToken ? { pageToken: cursor.pageToken } : {};
}

export function advanceLiveSearchCursor(
  cursor: LiveSearchCursor,
  nextPageToken?: string,
  usedExpansionRing = false,
): LiveSearchCursor | undefined {
  if (usedExpansionRing) {
    const nextRingIndex = cursor.ringIndex + 1;
    return nextRingIndex < LIVE_DISCOVERY_EXPANSION_RINGS_KM.length
      ? { ringIndex: nextRingIndex }
      : undefined;
  }
  if (cursor.pageToken) return { ringIndex: 0 };
  if (nextPageToken) return { pageToken: nextPageToken, ringIndex: -1 };
  return { ringIndex: 0 };
}

export function hasMoreLiveSearch(cursor?: LiveSearchCursor): boolean {
  return Boolean(cursor && (
    cursor.pageToken
    || (cursor.ringIndex >= 0 && cursor.ringIndex < LIVE_DISCOVERY_EXPANSION_RINGS_KM.length)
  ));
}

export function shouldContinueLiveDiscoveryBatch(
  venueCount: number,
  pagesLoaded: number,
  cursor?: LiveSearchCursor,
  targetCount = LIVE_DISCOVERY_BATCH_SIZE,
): boolean {
  return venueCount < targetCount
    && pagesLoaded < LIVE_DISCOVERY_MAX_PAGES_PER_BATCH
    && hasMoreLiveSearch(cursor);
}
