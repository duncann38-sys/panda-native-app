import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Discovery automatically loads bounded pages after the first 100 results', () => {
  const screen = read('../app/(tabs)/index.tsx');
  const continuity = read('../utils/discovery-continuity.ts');
  const search = read('../utils/live-discovery-search.ts');
  assert.match(screen, /onScroll=\{\(event\)/);
  assert.match(screen, /removeClippedSubviews=\{false\}[\s\S]{0,80}windowSize=\{9\}/);
  assert.match(screen, /onEndReached=\{requestMoreDiscoveryAtEnd\}/);
  assert.match(screen, /nextLiveDiscoveryBatchTarget\(categoryIds\.size\)/);
  assert.match(screen, /FEED_BOTTOM_CLEARANCE/);
  assert.match(continuity, /shouldLoadMoreDiscoveryPage/);
  assert.match(search, /LIVE_DISCOVERY_CATEGORY_LIMIT = 100/);
  assert.match(search, /LIVE_DISCOVERY_MAX_CATEGORY_RESULTS = 500/);
});

test('Stays never shows phone-area cards after another location is selected', () => {
  const screen = read('../app/(tabs)/index.tsx');
  assert.match(screen, /staySearchResults === null\) return staySearchLocation\.trim\(\) \? \[\] : filteredVenues/);
  assert.match(screen, /staySearchRequestId\.current \+= 1/);
  assert.match(screen, /setStaySearchResults\(\[\]\)/);
  assert.match(screen, /hasNamedLocation \? null : coordinates/);
});

test('Expedia booking, Airbnb search, and directions stay inside Panda', () => {
  const screen = read('../app/(tabs)/index.tsx');
  const detail = read('../app/stay/[id].tsx');
  const browser = read('../app/stay/search.tsx');
  assert.doesNotMatch(screen, /WebBrowser\.openBrowserAsync/);
  assert.match(screen, /pathname: '\/stay\/search',\s*params: \{\s*provider: 'airbnb'/);
  assert.match(screen, /pathname: '\/stay\/search',\s*params: \{\s*provider: 'expedia'/);
  assert.ok(screen.includes('radiusKm: STAY_SEARCH_RADIUS_METERS / 1000'));
  assert.ok(screen.includes('onBook={() =>'));
  assert.ok(screen.includes('onOpenPhotos={() =>'));
  assert.ok(detail.includes("pathname: '/stay/search', params: { provider: 'expedia'"));
  assert.match(detail, /pathname: '\/map'/);
  assert.match(detail, /Book direct/);
  assert.doesNotMatch(detail, /Search Expedia|checkout with Expedia|stay-direct-booking-link|provider: 'maps'/);
  assert.match(browser, /<WebView/);
  assert.match(browser, /allowedProviderUrl\(url, provider\)/);
});

test('Stays show swipeable property photos and retain up to ten provider images', () => {
  const row = read('../components/StaySuggestionRow.tsx');
  const mapping = read('../utils/stay-search.ts');
  assert.match(row, /maxDimension=\{500\}[^>]*showPagination=\{false\}/);
  assert.doesNotMatch(row, /prefetchAdjacentPhotos/);
  assert.match(row, /stay-photos-/);
  assert.match(row, /stay-book-/);
  assert.match(mapping, /slice\(0, 10\)/);
  const gallery = read('../app/stay/photos/[id].tsx');
  assert.match(gallery, /maxDimension=\{1600\}/);
  assert.match(gallery, /showPagination=\{false\}/);
  assert.match(gallery, /prefetchAdjacentPhotos/);
  assert.match(gallery, /stay-photo-gallery-close/);
});

test('Stay booking fallback never opens a browser outside Panda', () => {
  const reservation = read('../components/VenueReservationScreen.tsx');
  assert.match(reservation, /if \(isStayMode \|\| !target\?\.url\) return/);
  assert.match(reservation, /showBrowser && !isStayMode/);
  assert.ok(reservation.includes('!isStayMode ? <Pressable testID="reservation-page-external"'));
});
