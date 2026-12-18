import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  advanceLiveSearchCursor,
  hasMoreLiveSearch,
  liveDiscoverySearchQuery,
  liveSearchRequest,
  LIVE_DISCOVERY_SEARCH_QUERIES,
  LIVE_DISCOVERY_EXPANSION_RINGS_KM,
  LIVE_DISCOVERY_BATCH_SIZE,
  LIVE_DISCOVERY_MAX_PAGES_PER_BATCH,
  shouldContinueLiveDiscoveryBatch,
} from '../utils/live-discovery-search.ts';
import { classifyGooglePlace } from '../data/venue-categories.ts';

test('category searches use their WAP-style names and specific discovery queries', () => {
  assert.equal(liveDiscoverySearchQuery('Pubs'), 'pubs gastropubs beer gardens pub food');
  assert.equal(liveDiscoverySearchQuery('Brunch'), 'brunch');
  assert.equal(liveDiscoverySearchQuery('Burgers'), 'burger restaurants');
  assert.equal(liveDiscoverySearchQuery('Lebanese'), 'lebanese middle eastern');
  assert.equal(liveDiscoverySearchQuery('Live Music'), 'live music venues concert halls karaoke music bars');
  assert.equal(liveDiscoverySearchQuery('Unknown category'), 'restaurants bars cafes');
  assert.equal(Object.keys(LIVE_DISCOVERY_SEARCH_QUERIES).length, 31);
});

test('live search rings expand after provider pages and stop at twenty kilometres', () => {
  assert.deepEqual(LIVE_DISCOVERY_EXPANSION_RINGS_KM, [1.2, 2.4, 3.6, 4, 6, 8, 10, 12, 16, 20]);
  assert.deepEqual(liveSearchRequest({ ringIndex: -1 }), {});
  assert.deepEqual(advanceLiveSearchCursor({ ringIndex: -1 }), { ringIndex: -1 });
  assert.deepEqual(liveSearchRequest({ ringIndex: 0 }), { expansionRingKm: 1.2 });
  const nextPage = advanceLiveSearchCursor({ ringIndex: 0 }, 'next-page-token');
  assert.deepEqual(nextPage, { pageToken: 'next-page-token', ringIndex: 0 });
  assert.deepEqual(liveSearchRequest(nextPage), { pageToken: 'next-page-token' });
  const exhaustedProviderPage = advanceLiveSearchCursor(nextPage, undefined);
  assert.deepEqual(exhaustedProviderPage, { ringIndex: 0 });
  assert.deepEqual(liveSearchRequest(exhaustedProviderPage), { expansionRingKm: 1.2 });
  assert.deepEqual(advanceLiveSearchCursor(exhaustedProviderPage, undefined, true), { ringIndex: 1 });
  assert.equal(liveSearchRequest({ ringIndex: 9 }).expansionRingKm, 20);
  assert.equal(advanceLiveSearchCursor({ ringIndex: 9 }, undefined, true), undefined);
  assert.equal(hasMoreLiveSearch({ ringIndex: -1 }), true);
  assert.equal(hasMoreLiveSearch(undefined), false);
});

test('sparse discovery batches fill to twenty places with a four-page request cap', () => {
  assert.equal(LIVE_DISCOVERY_BATCH_SIZE, 20);
  assert.equal(LIVE_DISCOVERY_MAX_PAGES_PER_BATCH, 4);
  assert.equal(shouldContinueLiveDiscoveryBatch(5, 1, { ringIndex: 0 }), true);
  assert.equal(shouldContinueLiveDiscoveryBatch(19, 3, { ringIndex: 0 }), true);
  assert.equal(shouldContinueLiveDiscoveryBatch(20, 1, { ringIndex: 0 }), false);
  assert.equal(shouldContinueLiveDiscoveryBatch(5, 4, { ringIndex: 0 }), false);
  assert.equal(shouldContinueLiveDiscoveryBatch(5, 1, undefined), false);

  const screen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /while \(shouldContinueLiveDiscoveryBatch\(firstPageVenues\.length, pagesLoaded, cursor\)\)/);
  assert.match(screen, /setLiveVenues\(mergeIndexedVenuePages\(baseVenues, firstPageVenues\)\)/);

  const appConfig = readFileSync(new URL('../app.json', import.meta.url), 'utf8');
  assert.match(appConfig, /"versionCode":\s*153/);
});

test('category tags use both Google types and live query context without over-tagging All', () => {
  const classify = (primaryType, types, sourceQueries = [], name = 'Example venue') => classifyGooglePlace({
    name, type: primaryType, primaryType, types, sourceQueries,
  }).categories;
  assert.ok(classify('beer_garden', ['beer_garden']).includes('Pubs'));
  assert.ok(classify('sports_complex', ['sports_complex']).includes('Sports'));
  assert.ok(classify('concert_hall', ['concert_hall']).includes('Live Music'));
  assert.ok(classify('restaurant', ['restaurant'], ['American diner']).includes('American'));
  assert.ok(classify('restaurant', ['restaurant'], ['Lebanese Middle Eastern']).includes('Lebanese'));
  assert.ok(classify('restaurant', ['restaurant'], ['burger restaurants']).includes('Burgers'));
  assert.ok(classify('meal_takeaway', ['meal_takeaway'], [], "Bronson's burgers").includes('Burgers'));
  assert.ok(classify('restaurant', ['restaurant'], ['steakhouses barbecue restaurants']).includes('Meat'));
  assert.equal(classify('cafe', ['cafe'], ['burger restaurants']).includes('Burgers'), false);
  assert.equal(classify('cafe', ['cafe'], ['american diner']).includes('American'), false);
  assert.ok(classify('bar', ['bar'], ['live music venues concert halls karaoke music bars']).includes('Live Music'));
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
