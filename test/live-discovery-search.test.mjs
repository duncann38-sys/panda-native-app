import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  advanceLiveSearchCursor,
  hasMoreLiveSearch,
  liveDiscoveryRingLocations,
  liveDiscoverySearchQuery,
  liveDiscoverySupplementalQueries,
  liveSearchRequest,
  LIVE_DISCOVERY_SEARCH_QUERIES,
  LIVE_DISCOVERY_EXPANSION_RINGS_KM,
  LIVE_DISCOVERY_RING_CENTER_COUNT,
  LIVE_DISCOVERY_INITIAL_BATCH_TARGET,
  LIVE_DISCOVERY_CATEGORY_LIMIT,
  LIVE_DISCOVERY_BATCH_SIZE,
  LIVE_DISCOVERY_MAX_CATEGORY_RESULTS,
  LIVE_DISCOVERY_MAX_PAGES_PER_BATCH,
  LIVE_DISCOVERY_PROVIDER_PAGE_LIMIT,
  nextLiveDiscoveryBatchTarget,
  shouldContinueLiveDiscoveryBatch,
} from '../utils/live-discovery-search.ts';
import { classifyGooglePlace } from '../data/venue-categories.ts';
import { mergeLimitedSearchResults } from '../utils/discovery-feed.ts';

test('category searches use concise queries with focused pub and bar coverage', () => {
  assert.equal(
    liveDiscoverySearchQuery('Pubs'),
    'pubs',
  );
  assert.equal(liveDiscoverySearchQuery('Bar'), 'bars');
  assert.deepEqual(liveDiscoverySupplementalQueries('Pubs'), ['traditional pubs', 'gastropubs']);
  assert.deepEqual(liveDiscoverySupplementalQueries('Bar'), ['cocktail bars', 'wine bars']);
  assert.equal(liveDiscoverySearchQuery('Stays'), 'hotels bed and breakfast B&B guest houses inns hostels motels lodging');
  assert.equal(liveDiscoverySearchQuery('Sports'), 'sports bars sports pubs pubs showing live sports football rugby cricket darts and bowling');
  assert.ok(readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8').includes("label: 'Stays'"));
  assert.equal(liveDiscoverySearchQuery('Brunch'), 'brunch');
  assert.equal(liveDiscoverySearchQuery('Burgers'), 'burger restaurants');
  assert.equal(liveDiscoverySearchQuery('Retail'), 'fashion retail clothes shoes shopping');
  assert.equal(liveDiscoverySearchQuery('Shops'), 'off licence liquor store wine shop convenience store');
  assert.deepEqual(liveDiscoverySupplementalQueries('Shops'), [
    'supermarket Tesco Express Sainsbury Local Co-op Waitrose M&S Food',
    'Costcutter SPAR One Stop Best-one Budgens Londis Nisa Bargain Booze',
    'petrol station shop gas station convenience store',
    'bakery',
  ]);
  assert.ok(liveDiscoverySupplementalQueries('Pubs', { lat: 51.479, lng: -0.142 }).includes('Duchess Belle Battersea pub rooms'));
  assert.equal(liveDiscoverySupplementalQueries('Pubs', { lat: 53.48, lng: -2.24 }).includes('Duchess Belle Battersea pub rooms'), false);
  assert.equal(
    liveDiscoverySearchQuery('Places of Interest'),
    'tourist attractions museums art galleries landmarks historical sites monuments parks',
  );
  assert.equal(liveDiscoverySearchQuery('Unknown category'), 'restaurants bars cafes');
  assert.equal(Object.keys(LIVE_DISCOVERY_SEARCH_QUERIES).length, 30);
  for (const removed of ['American', 'Turkish', 'Lebanese', 'Live Music']) {
    assert.equal(Object.hasOwn(LIVE_DISCOVERY_SEARCH_QUERIES, removed), false);
  }
});

test('live search reads all provider pages and supplemental first pages before ring searches', () => {
  assert.deepEqual(LIVE_DISCOVERY_EXPANSION_RINGS_KM, [1.6, 3.5, 6.5, 11, 18]);
  assert.equal(LIVE_DISCOVERY_RING_CENTER_COUNT, 6);
  assert.deepEqual(liveSearchRequest({ ringIndex: -1 }), {});
  assert.deepEqual(advanceLiveSearchCursor({ ringIndex: -1 }), { ringIndex: 0 });
  const nextPage = advanceLiveSearchCursor({ ringIndex: -1 }, 'next-page-token');
  assert.deepEqual(nextPage, { pageToken: 'next-page-token', pageNumber: 2, ringIndex: -1 });
  assert.deepEqual(liveSearchRequest(nextPage), { pageToken: 'next-page-token' });
  const thirdPage = advanceLiveSearchCursor(nextPage, 'third-page-token');
  assert.deepEqual(thirdPage, { pageToken: 'third-page-token', pageNumber: 3, ringIndex: -1 });
  const exhaustedProviderPage = advanceLiveSearchCursor(thirdPage, 'fourth-page-token');
  assert.deepEqual(exhaustedProviderPage, { ringIndex: 0 });
  assert.deepEqual(liveSearchRequest(exhaustedProviderPage), {});
  assert.deepEqual(advanceLiveSearchCursor(exhaustedProviderPage, undefined, true), { ringIndex: 1 });
  assert.deepEqual(advanceLiveSearchCursor({ ringIndex: 1 }, undefined, true), { ringIndex: 2 });
  assert.deepEqual(advanceLiveSearchCursor({ ringIndex: 2 }, undefined, true), { ringIndex: 3 });
  assert.deepEqual(advanceLiveSearchCursor({ ringIndex: 3 }, undefined, true), { ringIndex: 4 });
  assert.equal(advanceLiveSearchCursor({ ringIndex: 4 }, undefined, true), undefined);
  assert.deepEqual(liveDiscoveryRingLocations({ lat: 51.5, lng: -0.1 }, 0).length, 6);
  assert.deepEqual(liveDiscoveryRingLocations({ lat: 51.5, lng: -0.1 }, 99), []);
  assert.equal(hasMoreLiveSearch({ ringIndex: -1 }), false);
  assert.equal(hasMoreLiveSearch(undefined), false);
});

test('discovery loads in 100-result scroll batches up to a safe 500-result cap', () => {
  assert.equal(LIVE_DISCOVERY_INITIAL_BATCH_TARGET, 100);
  assert.equal(LIVE_DISCOVERY_CATEGORY_LIMIT, 100);
  assert.equal(LIVE_DISCOVERY_BATCH_SIZE, 100);
  assert.equal(LIVE_DISCOVERY_MAX_CATEGORY_RESULTS, 500);
  assert.equal(LIVE_DISCOVERY_PROVIDER_PAGE_LIMIT, 3);
  assert.equal(LIVE_DISCOVERY_MAX_PAGES_PER_BATCH, 37);
  assert.equal(nextLiveDiscoveryBatchTarget(0), 100);
  assert.equal(nextLiveDiscoveryBatchTarget(100), 200);
  assert.equal(nextLiveDiscoveryBatchTarget(450), 500);
  assert.equal(nextLiveDiscoveryBatchTarget(500), 500);
  assert.equal(nextLiveDiscoveryBatchTarget(Number.NaN), 100);
  assert.equal(shouldContinueLiveDiscoveryBatch(5, 1, { ringIndex: 0 }), true);
  assert.equal(shouldContinueLiveDiscoveryBatch(99, 19, { ringIndex: 2 }), true);
  assert.equal(shouldContinueLiveDiscoveryBatch(99, 1, { ringIndex: 0 }), true);
  assert.equal(shouldContinueLiveDiscoveryBatch(100, 1, { ringIndex: 0 }), false);
  assert.equal(shouldContinueLiveDiscoveryBatch(100, 1, { ringIndex: 0 }, 200), true);
  assert.equal(shouldContinueLiveDiscoveryBatch(199, 1, { ringIndex: 0 }, 200), true);
  assert.equal(shouldContinueLiveDiscoveryBatch(200, 1, { ringIndex: 0 }, 200), false);
  assert.equal(shouldContinueLiveDiscoveryBatch(500, 1, { ringIndex: 0 }, 500), false);
  assert.equal(shouldContinueLiveDiscoveryBatch(5, 37, { ringIndex: 0 }), false);
  assert.equal(shouldContinueLiveDiscoveryBatch(5, 1, undefined), false);

  const screen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /while \(shouldContinueLiveDiscoveryBatch\([\s\S]{0,120}LIVE_DISCOVERY_INITIAL_BATCH_TARGET/);
  assert.match(screen, /const targetCount = nextLiveDiscoveryBatchTarget\(categoryIds\.size\)/);
  assert.match(screen, /while \(shouldContinueLiveDiscoveryBatch\([\s\S]{0,120}targetCount/);
  assert.match(screen, /LIVE_DISCOVERY_MAX_CATEGORY_RESULTS/);
  const loadMore = screen.slice(screen.indexOf('const loadMoreFeed = useCallback'), screen.indexOf('const requestMoreDiscoveryAtEnd = useCallback'));
  assert.doesNotMatch(loadMore, /categoryIds\.size >= LIVE_DISCOVERY_CATEGORY_LIMIT/);
  assert.match(screen, /allVenueIds\.size >= LIVE_DISCOVERY_MAX_CATEGORY_RESULTS \|\| !hasMoreLiveSearch\(cursor\)/);
  assert.match(screen, /setInitialBatchLoading\(true\)/);
  assert.match(screen, /discovery-initial-batch-loading/);
  assert.match(screen, /fetchLiveSearchBatch/);
  assert.match(screen, /RING_CONCURRENCY = 2/);
  assert.match(screen, /tagSearchResultForCategory\(venue, category\)/);
  assert.match(screen, /category === 'Pubs' && !venue\.discoveryCategories\?\.includes\('Pubs'\)/);
  assert.match(screen, /category === 'Stays' && !venue\.discoveryCategories\?\.includes\('Stays'\)/);
  assert.match(screen, /setLiveVenues\(mergeIndexedVenuePages\(baseVenues, firstPageVenues\)\)/);
  assert.match(screen, /NEARBY_CACHE_MAX_VENUES = 120/);
  assert.match(screen, /windowSize=\{11\}/);
  assert.match(screen, /removeClippedSubviews=\{false\}/);
  assert.doesNotMatch(screen, /warming categories/);

  const appConfig = readFileSync(new URL('../app.json', import.meta.url), 'utf8');
  assert.match(appConfig, /"versionCode":\s*178/);
});

test('scroll batches append unique results without exceeding the safety cap', () => {
  let venues = Array.from({ length: 100 }, (_, index) => ({ id: `place-${index}`, distanceMeters: index }));
  const includedIds = new Set(venues.map(venue => venue.id));
  for (const expectedCount of [200, 300, 400, 500]) {
    const target = nextLiveDiscoveryBatchTarget(venues.length);
    const incoming = Array.from({ length: 150 }, (_, index) => ({
      id: `place-${venues.length + index}`,
      distanceMeters: index,
    }));
    venues = mergeLimitedSearchResults(venues, incoming, includedIds, target);
    assert.equal(venues.length, expectedCount);
    assert.equal(includedIds.size, expectedCount);
  }
  assert.equal(nextLiveDiscoveryBatchTarget(venues.length), 500);
});

test('Stays results classify lodging separately and Duchess Belle remains a pub', () => {
  assert.equal(liveDiscoverySearchQuery('Stays'), 'hotels bed and breakfast B&B guest houses inns hostels motels lodging');
  const hotel = classifyGooglePlace({ name: 'River House', type: 'Hotel', primaryType: 'hotel', types: ['lodging', 'hotel'] });
  assert.equal(hotel.primary, 'Stay');
  assert.ok(hotel.categories.includes('Stays'));
  const bnb = classifyGooglePlace({ name: 'The Cottage B&B', type: 'bed_and_breakfast', primaryType: 'bed_and_breakfast', types: ['bed_and_breakfast', 'lodging'] });
  assert.equal(bnb.primary, 'Stay');
  assert.ok(bnb.categories.includes('Stays'));
  assert.equal(bnb.categories.includes('Pubs'), false);
  const duchess = classifyGooglePlace({ id: 'ChIJ7cDCPgIFdkgRc1iy60eGlLU', name: 'Duchess Belle', type: 'Pub', primaryType: 'bar', types: ['bar'] });
  assert.equal(duchess.primary, 'Pub');
  assert.ok(duchess.categories.includes('Pubs'));
});

test('category tags use both Google types and live query context without over-tagging All', () => {
  const classify = (primaryType, types, sourceQueries = [], name = 'Example venue') => classifyGooglePlace({
    name, type: primaryType, primaryType, types, sourceQueries,
  }).categories;
  assert.ok(classify('beer_garden', ['beer_garden']).includes('Pubs'));
  assert.ok(classify('brewery_taproom', ['brewery_taproom']).includes('Pubs'));
  assert.ok(classify('pub', ['pub'], [], 'The Old Crown').includes('Pubs'));
  assert.ok(classify('bar', ['bar'], ['traditional Irish pubs']).includes('Pubs'));
  assert.ok(classify('sports_complex', ['sports_complex']).includes('Sports'));
  assert.ok(classify('pub', ['pub'], ['sports bars sports pubs pubs showing live sports football rugby cricket darts and bowling'], 'The Red Lion').includes('Sports'));
  assert.ok(classify('pub', ['pub'], [], 'The Old Crown').includes('Pubs'));
  assert.equal(classify('pub', ['pub'], [], 'The Old Crown').includes('Sports'), false);
  assert.ok(classify('concert_hall', ['concert_hall']).includes('Places of Interest'));
  assert.ok(classify('park', ['park']).includes('Places of Interest'));
  assert.equal(classify('restaurant', ['restaurant'], ['American diner']).includes('American'), false);
  assert.equal(classify('restaurant', ['restaurant'], ['Lebanese Middle Eastern']).includes('Lebanese'), false);
  assert.ok(classify('restaurant', ['restaurant'], ['burger restaurants']).includes('Burgers'));
  assert.ok(classify('meal_takeaway', ['meal_takeaway'], [], "Bronson's burgers").includes('Burgers'));
  assert.ok(classify('restaurant', ['restaurant'], ['steakhouses barbecue restaurants']).includes('Meat'));
  assert.equal(classify('cafe', ['cafe'], ['burger restaurants']).includes('Burgers'), false);
  assert.equal(classify('cafe', ['cafe'], ['american diner']).includes('American'), false);
  assert.equal(classify('bar', ['bar'], ['live music venues concert halls karaoke music bars']).includes('Live Music'), false);
  assert.ok(classify('bar', ['bar'], ['pubs gastropubs beer gardens']).includes('Pubs'));
  assert.ok(classify('bar', ['bar'], ['nightlife bars clubs dance halls karaoke']).includes('Nightlife'));
  const genericBar = classify('bar', ['bar']);
  assert.equal(genericBar.includes('Pubs'), false);
  assert.equal(genericBar.includes('Sports'), false);
  assert.equal(genericBar.includes('Live Music'), false);
  const allRestaurant = classify('restaurant', ['restaurant'], [liveDiscoverySearchQuery('All')]);
  assert.equal(allRestaurant.includes('Pubs'), false);
  assert.equal(allRestaurant.includes('Burgers'), false);
  assert.equal(allRestaurant.includes('Coffee'), false);
});

test('named bar and pub fixtures match their selected categories without leaking Hotels', () => {
  const nolan = classifyGooglePlace({
    name: 'The Nolan',
    type: 'bar',
    primaryType: 'bar',
    types: ['bar', 'point_of_interest'],
    sourceQueries: [liveDiscoverySearchQuery('Pubs')],
  });
  assert.ok(nolan.categories.includes('Pubs'));

  const twoDrops = classifyGooglePlace({
    name: 'Two Drops',
    type: 'bar',
    primaryType: 'bar',
    types: ['bar'],
    sourceQueries: [liveDiscoverySearchQuery('Bar')],
  });
  assert.ok(twoDrops.categories.includes('Bar'));
  assert.equal(twoDrops.categories.includes('Pubs'), false);

  const publicHouse = classifyGooglePlace({
    name: 'Chelsea Public House',
    type: 'public house',
    primaryType: 'public house',
    types: ['public house'],
    sourceQueries: [liveDiscoverySearchQuery('Pubs')],
  });
  assert.ok(publicHouse.categories.includes('Pubs'));

  const hotel = classifyGooglePlace({
    name: 'Hotel with a bar',
    type: 'hotel',
    primaryType: 'hotel',
    types: ['hotel', 'bar'],
    sourceQueries: [liveDiscoverySearchQuery('Pubs')],
  });
  assert.ok(hotel.categories.includes('Stays'));
  assert.equal(hotel.categories.includes('Pubs'), false);
});

test('retail contains commercial fashion and shoe stores while Shops contains supermarkets, bakeries, groceries and off-licences', () => {
  const classify = (primaryType, types, name) => classifyGooglePlace({
    name, type: primaryType, primaryType, types,
  }).categories;
  assert.deepEqual(classify('clothing_store', ['clothing_store'], 'Ralph Lauren Battersea'), ['Retail']);
  assert.deepEqual(classify('shoe_store', ['shoe_store'], 'OFFICE Battersea Power Station'), ['Retail']);
  assert.deepEqual(classify('sportswear_store', ['sportswear_store'], 'Adidas'), ['Retail']);
  assert.deepEqual(classify('department_store', ['department_store'], 'Peter Jones & Partners'), ['Retail']);
  assert.deepEqual(classify('store', ['store'], 'Zara'), ['Retail']);
  assert.ok(classify('supermarket', ['supermarket'], 'Little Supermarket').includes('Shops'));
  assert.ok(classify('bakery', ['bakery'], 'Mahali Bakery').includes('Shops'));
  assert.ok(classify('store', ['store'], 'Off Licence').includes('Shops'));
  assert.ok(classify('grocery_store', ['grocery_store'], 'Corner Shop').includes('Shops'));
  assert.equal(classify('restaurant', ['restaurant'], 'Market Kitchen').includes('Shops'), false);
  // Lodging is isolated in Stays, even when Google also tags it as a pub.
  const innWithRooms = classify('inn', ['inn', 'lodging'], 'The Windmill on the Common');
  assert.deepEqual(innWithRooms, ['Stays']);
  const pubWithRooms = classify('bed_and_breakfast', ['bed_and_breakfast', 'pub'], 'The Crown Pub & Rooms');
  assert.deepEqual(pubWithRooms, ['Stays']);
  const pubsSearch = liveDiscoverySearchQuery('Pubs');
  assert.equal(pubsSearch, 'pubs');
  assert.equal(classifyGooglePlace({
    name: 'The Crown B&B', type: 'bed_and_breakfast', primaryType: 'bed_and_breakfast',
    types: ['bed_and_breakfast', 'lodging'], sourceQueries: [pubsSearch],
  }).categories.includes('Pubs'), false);
  const standaloneStay = classifyGooglePlace({
    name: 'The Cottage B&B', type: 'bed_and_breakfast', primaryType: 'bed_and_breakfast',
    types: ['bed_and_breakfast', 'lodging'], sourceQueries: [liveDiscoverySearchQuery('All')],
  });
  assert.equal(standaloneStay.categories.includes('Pubs'), false);
  assert.deepEqual(standaloneStay.categories, ['Stays']);
  assert.equal(standaloneStay.categories.includes('Stays'), true);
  assert.equal(standaloneStay.primary, 'Stay');
  const duchessBelle = classifyGooglePlace({
    id: 'ChIJ7cDCPgIFdkgRc1iy60eGlLU', name: 'Duchess Belle', type: 'Pub',
    primaryType: 'bar', types: ['bar'], sourceQueries: [pubsSearch],
  });
  assert.equal(duchessBelle.primary, 'Pub');
  assert.ok(duchessBelle.categories.includes('Pubs'));
  // Sightseeing / amusement_center must not leak into Sports
  assert.equal(classify('amusement_center', ['amusement_center'], 'London Dungeon').includes('Sports'), false);
  assert.equal(classify('tourist_attraction', ['tourist_attraction'], 'Battersea Power Station').includes('Sports'), false);
});

test('explicit cuisine labels prevent unrelated restaurants matching a broad category query', () => {
  const portugueseRestaurant = classifyGooglePlace({
    name: 'A Toca Restaurant',
    type: 'Portuguese Restaurant',
    primaryType: 'restaurant',
    types: ['restaurant'],
    sourceQueries: ['turkish restaurants'],
  });
  assert.equal(portugueseRestaurant.categories.includes('Turkish'), false);
  assert.ok(portugueseRestaurant.categories.includes('Lunch'));
});

test('native discovery uses its guarded category classification instead of stale provider tags', () => {
  const screen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /discoveryCategories: classification\.categories/);
  assert.doesNotMatch(screen, /stringArray\(result\.categories\).*DiscoveryCategory/);
});

test('Happy Hour & Deals has a Discover drawer category, live search queries, and badges on Discover and detail cards', () => {
  assert.equal(liveDiscoverySearchQuery('Happy Hour & Deals'), 'happy hour cocktail bars 2 for 1 drinks deals');
  const happyBar = classifyGooglePlace({
    name: 'Be At One Battersea',
    type: 'Cocktail Bar',
    primaryType: 'bar',
    types: ['bar'],
    sourceQueries: ['happy hour cocktail bars 2 for 1 drinks deals'],
  });
  assert.ok(happyBar.categories.includes('Happy Hour & Deals'));

  const indexScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(indexScreen, /label:\s*'Happy Hour & Deals'/);

  const suggestionRow = readFileSync(new URL('../components/SuggestionRow.tsx', import.meta.url), 'utf8');
  assert.match(suggestionRow, /venueDealBadge\(venue\)/);
  assert.match(suggestionRow, /suggestion-deal-/);

  const detailScreen = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  assert.match(detailScreen, /venueDealBadge\(venue\)/);
  assert.match(detailScreen, /venue-detail-deal-/);
});
