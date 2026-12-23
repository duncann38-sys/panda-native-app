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
  Pubs: 'pubs',
  Stays: 'hotels bed and breakfast B&B guest houses inns hostels motels lodging',
  Meat: 'steakhouses barbecue restaurants',
  Bar: 'bars',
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
  Sports: 'sports bars sports pubs pubs showing live sports football rugby cricket darts and bowling',
  Nightlife: 'nightlife bars clubs dance halls karaoke',
  Shops: 'off licence liquor store wine shop convenience store',
  Retail: 'fashion retail clothes shoes shopping',
  'Places of Interest': 'tourist attractions museums art galleries landmarks historical sites monuments parks',
};

export const LIVE_DISCOVERY_SUPPLEMENTAL_QUERIES: Partial<Record<DiscoveryCategory | 'All', readonly string[]>> = {
  Pubs: ['traditional pubs', 'gastropubs'],
  Bar: ['cocktail bars', 'wine bars'],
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

const DUCHESS_BELLE_CENTER = { lat: 51.4791787, lng: -0.1424888 };
const DUCHESS_BELLE_NEARBY_QUERY = 'Duchess Belle Battersea pub rooms';

function isNearDuchessBelle(origin: { lat: number; lng: number } | undefined) {
  if (!origin || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lng)) return false;
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = toRadians(DUCHESS_BELLE_CENTER.lat - origin.lat);
  const longitudeDelta = toRadians(DUCHESS_BELLE_CENTER.lng - origin.lng);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(toRadians(origin.lat)) * Math.cos(toRadians(DUCHESS_BELLE_CENTER.lat))
      * Math.sin(longitudeDelta / 2) ** 2;
  const distanceMeters = 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return distanceMeters <= 18_000;
}

export function liveDiscoverySupplementalQueries(
  category: string,
  origin?: { lat: number; lng: number },
): readonly string[] {
  const standardQueries = LIVE_DISCOVERY_SUPPLEMENTAL_QUERIES[category as DiscoveryCategory | 'All'] ?? [];
  if (category !== 'Pubs' || !isNearDuchessBelle(origin)) return standardQueries;
  return [...standardQueries, DUCHESS_BELLE_NEARBY_QUERY];
}

export const LIVE_DISCOVERY_EXPANSION_RINGS_KM = [1.6, 3.5, 6.5, 11, 18] as const;
export const LIVE_DISCOVERY_RING_CENTER_COUNT = 6;
export const LIVE_DISCOVERY_INITIAL_BATCH_TARGET = 100;
export const LIVE_DISCOVERY_CATEGORY_LIMIT = 100;
export const LIVE_DISCOVERY_BATCH_SIZE = LIVE_DISCOVERY_CATEGORY_LIMIT;
export const LIVE_DISCOVERY_MAX_CATEGORY_RESULTS = 500;
export const LIVE_DISCOVERY_PROVIDER_PAGE_LIMIT = 3;
const LIVE_DISCOVERY_MAX_SUPPLEMENTAL_QUERIES = Math.max(
  0,
  ...Object.values(LIVE_DISCOVERY_SUPPLEMENTAL_QUERIES).map((queries) => queries?.length ?? 0),
);
// Count provider pages, category-specific first-page queries, and ring-centre searches.
export const LIVE_DISCOVERY_MAX_PAGES_PER_BATCH =
  LIVE_DISCOVERY_PROVIDER_PAGE_LIMIT
  + LIVE_DISCOVERY_MAX_SUPPLEMENTAL_QUERIES
  + LIVE_DISCOVERY_EXPANSION_RINGS_KM.length * LIVE_DISCOVERY_RING_CENTER_COUNT;

export function nextLiveDiscoveryBatchTarget(currentCount: number): number {
  const count = Number.isFinite(currentCount) ? Math.max(0, Math.floor(currentCount)) : 0;
  return Math.min(LIVE_DISCOVERY_MAX_CATEGORY_RESULTS, count + LIVE_DISCOVERY_BATCH_SIZE);
}

export type LiveSearchCursor = {
  pageToken?: string;
  pageNumber?: number;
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
  if (cursor.pageToken) {
    const currentPage = cursor.pageNumber ?? 2;
    return nextPageToken && currentPage < LIVE_DISCOVERY_PROVIDER_PAGE_LIMIT
      ? { pageToken: nextPageToken, pageNumber: currentPage + 1, ringIndex: -1 }
      : { ringIndex: 0 };
  }
  if (nextPageToken) return { pageToken: nextPageToken, pageNumber: 2, ringIndex: -1 };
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
