import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const discoveryScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const mapScreen = readFileSync(new URL('../app/(tabs)/map.tsx', import.meta.url), 'utf8');
const suggestionRow = readFileSync(new URL('../components/SuggestionRow.tsx', import.meta.url), 'utf8');
const nonHospitalityCard = readFileSync(new URL('../components/NonHospitalityCard.tsx', import.meta.url), 'utf8');
const venueDetail = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
const venueGallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');
const venuePhotoCarousel = readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');

test('a new category replaces a cancelled request without polling on a five-second lock', () => {
  const categoryLoader = discoveryScreen.slice(
    discoveryScreen.indexOf('const loadExpandedCategory = useCallback'),
    discoveryScreen.indexOf('const loadMoreFeed = useCallback'),
  );
  assert.match(categoryLoader, /pendingCategorySelection\.current\.request\(selectedCategory\)/);
  assert.doesNotMatch(categoryLoader, /waitedMs|setTimeout\(resolve,\s*100\)/);
  assert.match(categoryLoader, /resumePendingCategoryLoad\(\)/);
  assert.match(discoveryScreen, /pendingCategorySelection\.current\.take\(false\)/);
  assert.match(discoveryScreen, /pendingCategorySelection\.current\.clear\(\)/);
  assert.match(discoveryScreen, /const prefetchDiscoveryVenue = useCallback/);
  assert.match(discoveryScreen, /onPrefetchVenue=\{prefetchDiscoveryVenue\}/);
});

test('Back from directions restores the originating venue when history is missing', () => {
  const closeDirections = mapScreen.slice(
    mapScreen.indexOf('const closeDirections ='),
    mapScreen.indexOf('const returnFromMap ='),
  );
  const returnToVenue = closeDirections.slice(
    closeDirections.indexOf('const returnVenue ='),
    closeDirections.indexOf('setDirectionsVenue(null)'),
  );
  assert.match(closeDirections, /if \(directionsReturn === 'back'\)/);
  assert.match(returnToVenue, /const returnVenue = directionsVenue \?\? dynamicDirectionsVenue/);
  assert.match(returnToVenue, /router\.dismissTo\(\{[\s\S]*pathname: '\/venue\/\[id\]'[\s\S]*venueData: JSON\.stringify\(returnVenue\)/);
  const targetedReturnIndex = returnToVenue.indexOf('router.dismissTo(');
  const historyFallbackIndex = returnToVenue.indexOf('router.back()');
  assert.ok(targetedReturnIndex >= 0 && (historyFallbackIndex < 0 || targetedReturnIndex < historyFallbackIndex));
});

test('Discovery publishes each nearby search result as soon as its page arrives', () => {
  const initialLoader = discoveryScreen.slice(
    discoveryScreen.indexOf('const loadLiveVenues = useCallback'),
    discoveryScreen.indexOf('const loadExpandedCategory = useCallback'),
  );
  const scrollLoader = discoveryScreen.slice(
    discoveryScreen.indexOf('const loadMoreFeed = useCallback'),
    discoveryScreen.indexOf('const requestMoreDiscoveryAtEnd = useCallback'),
  );
  assert.match(initialLoader, /const publishExpandedPage = \(page: DiscoveryPage\) =>/);
  assert.match(initialLoader, /requestController\.signal,\s*publishExpandedPage,\s*\)/);
  assert.match(initialLoader, /feedVenueIds\.current\.set\('All', new Set\(allVenueIds\)\)/);
  assert.match(initialLoader, /setLiveVenues\(mergeIndexedVenuePages\(baseVenues, firstPageVenues\)\)/);
  assert.match(scrollLoader, /const publishMorePage = \(page: DiscoveryPage\) =>/);
  assert.match(scrollLoader, /requestController\.signal,\s*publishMorePage,\s*\)/);
  assert.match(scrollLoader, /feedVenueIds\.current\.set\(selectedCategory, new Set\(categoryIds\)\)/);
  assert.match(scrollLoader, /setLiveVenues\(mergeIndexedVenuePages\(liveVenuesRef\.current, eligible\)\)/);
});

test('Discovery renders ahead of fast scrolling and requests more before the list ends', () => {
  const discoveryList = discoveryScreen.slice(
    discoveryScreen.indexOf('<FlatList'),
    discoveryScreen.indexOf('</FlatList>'),
  );
  assert.match(discoveryList, /initialNumToRender=\{8\}/);
  assert.match(discoveryList, /maxToRenderPerBatch=\{12\}/);
  assert.match(discoveryList, /updateCellsBatchingPeriod=\{24\}/);
  assert.match(discoveryList, /windowSize=\{11\}/);
  assert.match(discoveryList, /scrollEventThrottle=\{64\}/);
  assert.match(discoveryList, /onEndReachedThreshold=\{1\.1\}/);
});

test('category changes reuse unchanged memoized rows and stable venue actions', () => {
  assert.match(discoveryScreen, /const DiscoveryFeedRow = React\.memo/);
  assert.match(discoveryScreen, /const openDiscoveryVenue = useCallback/);
  assert.match(discoveryScreen, /const prefetchDiscoveryVenue = useCallback/);
  assert.match(discoveryScreen, /onOpenVenue=\{openDiscoveryVenue\}/);
  assert.match(discoveryScreen, /onPrefetchVenue=\{prefetchDiscoveryVenue\}/);
  assert.match(discoveryScreen, /onToggleSaved=\{toggleVenueSaved\}/);
});

test('Discovery card and detail photos use disk-backed caching without changing other surfaces', () => {
  assert.match(suggestionRow, /cachePolicy=\{activitySurface === 'discovery' \? 'memory-disk' : 'memory'\}/);
  assert.equal(
    (nonHospitalityCard.match(/cachePolicy=\{activitySurface === 'discovery' \? 'memory-disk' : 'memory'\}/g) || []).length,
    3,
  );
  assert.match(venueDetail, /activityContext\?\.surface === 'discovery'[\s\S]*?cachePolicy=\{detailPhotoCachePolicy\}/);
  assert.match(venueGallery, /Image\.prefetch\(uri, cachePolicy\)/);
  assert.match(venuePhotoCarousel, /Image\.prefetch\(uri, cachePolicy\)/);
});
