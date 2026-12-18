import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  advanceLiveSearchCursor,
  hasMoreLiveSearch,
  liveDiscoveryRingLocations,
  liveDiscoverySearchQuery,
  liveSearchRequest,
  LIVE_DISCOVERY_SEARCH_QUERIES,
  LIVE_DISCOVERY_EXPANSION_RINGS_KM,
  LIVE_DISCOVERY_RING_CENTER_COUNT,
  LIVE_DISCOVERY_BATCH_SIZE,
  LIVE_DISCOVERY_MAX_PAGES_PER_BATCH,
  shouldContinueLiveDiscoveryBatch,
} from '../utils/live-discovery-search.ts';
import { classifyGooglePlace } from '../data/venue-categories.ts';

test('category searches use their WAP-style names and specific discovery queries', () => {
  assert.equal(
    liveDiscoverySearchQuery('Pubs'),
    'pubs public houses traditional pubs Irish pubs gastropubs beer gardens sports pubs taprooms breweries pub food',
  );
  assert.equal(liveDiscoverySearchQuery('Brunch'), 'brunch');
  assert.equal(liveDiscoverySearchQuery('Burgers'), 'burger restaurants');
  assert.match(liveDiscoverySearchQuery('Retail'), /fashion shops clothing stores.*Zara/);
  assert.match(liveDiscoverySearchQuery('Shops'), /off licences.*supermarkets.*corner shops/);
  assert.match(liveDiscoverySearchQuery('Places of Interest'), /museums landmarks.*parks/);
  assert.equal(liveDiscoverySearchQuery('Unknown category'), 'restaurants bars cafes');
  assert.equal(Object.keys(LIVE_DISCOVERY_SEARCH_QUERIES).length, 28);
  for (const removed of ['American', 'Turkish', 'Lebanese', 'Live Music']) {
    assert.equal(Object.hasOwn(LIVE_DISCOVERY_SEARCH_QUERIES, removed), false);
  }
});

test('live search follows WAP pages with six ring-centre searches', () => {
  assert.deepEqual(LIVE_DISCOVERY_EXPANSION_RINGS_KM, [1.6, 3.2, 4.8, 6.4, 8]);
  assert.equal(LIVE_DISCOVERY_RING_CENTER_COUNT, 6);
  assert.deepEqual(liveSearchRequest({ ringIndex: -1 }), {});
  assert.deepEqual(advanceLiveSearchCursor({ ringIndex: -1 }), { ringIndex: 0 });
  const nextPage = advanceLiveSearchCursor({ ringIndex: -1 }, 'next-page-token');
  assert.deepEqual(nextPage, { pageToken: 'next-page-token', ringIndex: -1 });
  assert.deepEqual(liveSearchRequest(nextPage), { pageToken: 'next-page-token' });
  const exhaustedProviderPage = advanceLiveSearchCursor(nextPage, 'third-page-token');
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

test('active discovery category loads target three hundred unique places', () => {
  assert.equal(LIVE_DISCOVERY_BATCH_SIZE, 300);
  assert.equal(LIVE_DISCOVERY_MAX_PAGES_PER_BATCH, 32);
  assert.equal(shouldContinueLiveDiscoveryBatch(5, 1, { ringIndex: 0 }), true);
  assert.equal(shouldContinueLiveDiscoveryBatch(99, 19, { ringIndex: 2 }), true);
  assert.equal(shouldContinueLiveDiscoveryBatch(299, 1, { ringIndex: 0 }), true);
  assert.equal(shouldContinueLiveDiscoveryBatch(300, 1, { ringIndex: 0 }), false);
  assert.equal(shouldContinueLiveDiscoveryBatch(5, 32, { ringIndex: 0 }), false);
  assert.equal(shouldContinueLiveDiscoveryBatch(5, 1, undefined), false);

  const screen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /while \(shouldContinueLiveDiscoveryBatch\([\s\S]{0,100}LIVE_DISCOVERY_CATEGORY_LIMIT/);
  assert.match(screen, /fetchLiveSearchBatch/);
  assert.match(screen, /tagSearchResultForCategory\(venue, category\)/);
  assert.match(screen, /setLiveVenues\(mergeIndexedVenuePages\(baseVenues, firstPageVenues\)\)/);
  assert.match(screen, /DISCOVERY_BACKGROUND_REQUESTS_PER_WINDOW = 24/);
  assert.match(screen, /DISCOVERY_BACKGROUND_PAUSE_MS = 750/);
  assert.match(screen, /NEARBY_CACHE_MAX_VENUES = 120/);
  assert.match(screen, /preloadedCategoryVenues\.current\.set\(selectedCategory, eligible\)/);
  assert.match(screen, /loadExpandedCategory\(candidate, true, request, true\)/);
  assert.doesNotMatch(screen, /warming categories/);

  const appConfig = readFileSync(new URL('../app.json', import.meta.url), 'utf8');
  assert.match(appConfig, /"versionCode":\s*156/);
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

test('retail contains fashion shops while Shops contains grocery and off-licence results', () => {
  const classify = (primaryType, types, name) => classifyGooglePlace({
    name, type: primaryType, primaryType, types,
  }).categories;
  assert.deepEqual(classify('clothing_store', ['clothing_store'], 'Zara'), ['Retail']);
  assert.deepEqual(classify('store', ['store'], 'Zara'), ['Retail']);
  assert.ok(classify('supermarket', ['supermarket'], 'Little Supermarket').includes('Shops'));
  assert.ok(classify('store', ['store'], 'Off Licence').includes('Shops'));
  assert.ok(classify('grocery_store', ['grocery_store'], 'Corner Shop').includes('Shops'));
  assert.ok(classify('department_store', ['department_store'], 'Department Store').includes('Shops'));
  assert.equal(classify('restaurant', ['restaurant'], 'Market Kitchen').includes('Shops'), false);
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
