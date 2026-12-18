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
  Pubs: 'pubs public houses traditional pubs Irish pubs gastropubs beer gardens sports pubs taprooms breweries pub food',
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
  Dinner: 'dinner restaurants',
  Drinks: 'cocktail bars wine bars',
  Sports: 'sports bars showing football cricket darts and bowling',
  Nightlife: 'nightlife bars clubs dance halls karaoke',
  Shops: 'shops off licences off licenses supermarkets small supermarkets mini supermarkets mini markets corner shops grocery stores convenience stores liquor stores wine shops',
  Retail: 'fashion shops clothing stores apparel boutiques shoe shops footwear stores Zara H&M Uniqlo Primark Mango COS designer fashion',
  'Places of Interest': 'places of interest tourist attractions museums landmarks historical sites monuments castles art galleries gardens parks zoos aquariums viewpoints observation decks places of worship theatres',
};

export const LIVE_DISCOVERY_EXPANSION_RINGS_KM = [1.6, 3.2, 4.8, 6.4, 8] as const;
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
