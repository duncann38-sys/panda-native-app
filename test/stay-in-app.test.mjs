import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Discovery automatically loads bounded pages after the first 100 results', () => {
  const screen = read('../app/(tabs)/index.tsx');
  const continuity = read('../utils/discovery-continuity.ts');
  const search = read('../utils/live-discovery-search.ts');
  assert.match(screen, /onScroll=\{\(event\)/);
  assert.match(screen, /removeClippedSubviews=\{false\}[\s\S]{0,80}windowSize=\{11\}/);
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
  const screen = read('../app/(tabs)/index.tsx');
  const row = read('../components/StaySuggestionRow.tsx');
  const mapping = read('../utils/stay-search.ts');
  assert.match(row, /maxDimension=\{500\}[^>]*showPagination=\{false\}/);
  assert.doesNotMatch(row, /prefetchAdjacentPhotos/);
  assert.match(row, /stay-photo-open-/);
  assert.doesNotMatch(row, />Photos</);
  assert.match(row, /stay-nightly-price-/);
  assert.match(row, /nightlyLabel/);
  assert.match(row, /stay-book-/);
  assert.match(mapping, /slice\(0, 10\)/);
  const detail = read('../app/stay/[id].tsx');
  assert.match(detail, /stay-detail-open-photos/);
  assert.match(detail, /stay-detail-nightly-price/);
  assert.match(detail, /\/night/);
  const gallery = read('../app/stay/photos/[id].tsx');
  assert.match(gallery, /maxDimension=\{1600\}/);
  assert.match(gallery, /showPagination=\{false\}/);
  assert.match(gallery, /prefetchAdjacentPhotos/);
  assert.match(gallery, /stay-photo-gallery-close/);
  assert.match(gallery, /stay-photo-counter/);
  assert.match(gallery, /onIndexChange=\{setCurrentIndex\}/);
  assert.match(gallery, /showPreview/);
  assert.match(gallery, /backgroundColor: '#000000'/);
  assert.match(gallery, /barStyle="light-content"/);
  assert.match(gallery, /color: '#FFFFFF'/);
  assert.match(screen, /rememberStayPhotoVenue\(item\)/);
  assert.match(screen, /pathname: '\/stay\/photos\/\[id\]', params: \{ id: item\.id \}/);
  assert.doesNotMatch(screen, /pathname: '\/stay\/photos\/\[id\]', params: \{ id: item\.id, venueData:/);
});

test('full-size Stay photos preserve their natural aspect ratio and keep the cached preview', () => {
  const gallery = read('../app/stay/photos/[id].tsx');
  const photo = read('../components/VenuePhoto.tsx');
  const carousel = read('../components/VenuePhotoCarousel.tsx');
  assert.match(gallery, /contentFit="contain"/);
  assert.match(photo, /contentFit = 'cover'/);
  assert.match(carousel, /contentFit = 'cover'/);
  assert.match(carousel, /cachePolicy = 'memory'/);
  assert.match(carousel, /Image\.prefetch\(uri, cachePolicy\)/);
  assert.match(gallery, /showPreview/);
  assert.match(gallery, /prefetchAdjacentPhotos/);
});

test('category changes show the first page without waiting for the full 100-result batch', () => {
  const screen = read('../app/(tabs)/index.tsx');
  assert.match(screen, /loadExpandedCategory\(nextCategory, false, undefined, true\)/);
  assert.match(screen, /!categoryLoadInFlight\.current[\s\S]{0,80}!liveLoadInFlight\.current/);
  assert.match(screen, /loadExpandedCategoryRef\.current\?\.\(nextCategory, false, undefined, true\)/);
  assert.match(screen, /loadExpandedCategory\(category, false, undefined, true\)/);
});

test('Directions expose a visible Back action and a location-aware Uber ride button', () => {
  const directions = read('../components/PandaRouteSheet.tsx');
  assert.match(directions, /route-sheet-close/);
  assert.match(directions, /arrow-back/);
  assert.match(directions, />Back</);
  assert.match(directions, /directions-uber-ride/);
  assert.match(directions, /buildUberRideLink/);
  const uberLink = read('../utils/uber-ride-link.ts');
  assert.match(uberLink, /pickup=my_location/);
  assert.match(uberLink, /dropoff\[latitude\]/);
});

test('Retail and POI discovery cards use verified hours and remove price-source labels', () => {
  const retail = read('../components/NonHospitalityCard.tsx');
  assert.match(retail, /retailOpeningTimeLabel\(venue\.openingHours, venue\.openNow\)/);
  assert.match(retail, /retail-opening-hours-/);
  assert.doesNotMatch(retail, /ratingCount\.toLocaleString\(\)\}\s*·/);
  assert.match(retail, /maxDimension=\{photoMaxDimension\}/);
  const prices = read('../utils/google-price-display.ts');
  assert.doesNotMatch(prices, /Google price range|Google price level/);
  assert.match(prices, /£'\.repeat\(symbolCount\)/);
});

test('Stay booking fallback never opens a browser outside Panda', () => {
  const reservation = read('../components/VenueReservationScreen.tsx');
  assert.match(reservation, /if \(isStayMode \|\| !target\?\.url\) return/);
  assert.match(reservation, /showBrowser && !isStayMode/);
  assert.ok(reservation.includes('!isStayMode ? <Pressable testID="reservation-page-external"'));
});
