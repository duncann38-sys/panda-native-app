import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LatestDiscoverySelection, shouldFillDiscovery, shouldLoadMoreDiscoveryPage } from '../utils/discovery-continuity.ts';
import { bangingDrawerLayout } from '../utils/banging-drawer-layout.ts';

test('a busy request does not consume or lose the latest category selection', () => {
  const queue = new LatestDiscoverySelection();
  queue.request('Coffee');
  assert.equal(queue.take(true), null);
  queue.request('Dinner');
  queue.request('Pubs');
  assert.equal(queue.take(false), 'Pubs');
  assert.equal(queue.take(false), null);
});
test('returning to All discards any queued category rather than loading it later', () => {
  const queue = new LatestDiscoverySelection();
  queue.request('Coffee');
  queue.clear();
  assert.equal(queue.take(false), null);
});
const short = { count: 2, busy: false, hasCursor: true, exhausted: false, attempts: 0, retryAt: 0, now: 100 };
test('short lists continue automatically without waiting for another scroll event', () => {
  assert.equal(shouldFillDiscovery(short), true);
  for (const change of [{ busy: true }, { hasCursor: false }, { exhausted: true }, { count: 8 }, { attempts: 3 }, { retryAt: 101 }])
    assert.equal(shouldFillDiscovery({ ...short, ...change }), false);
});
test('Banging keeps stable drawer geometry and a bounded horizontal venue list', () => {
  const drawer = readFileSync(new URL('../components/BangingDrawer.tsx', import.meta.url), 'utf8');
  const geometry = bangingDrawerLayout(72, 300, 48);
  assert.equal(geometry.height, 376);
  assert.equal(geometry.closedOffset, 328);
  assert.match(drawer, /bangingDrawerLayout\(72, VENUE_PREVIEW_CARD_HEIGHT, 48\)/);
  assert.doesNotMatch(drawer, /measureHeader|useLayoutEffect|onLayout=\{event => \{ if \(open\)/);
  assert.match(drawer, /const closedOffset = geometry\.closedOffset/);
  assert.match(drawer, /overshootClamping:\s*true/);
  assert.match(drawer, /viewabilityConfigCallbackPairs=\{bangingViewabilityPairs\}/);
  assert.match(drawer, /initialNumToRender=\{4\}/);
  assert.match(drawer, /maxToRenderPerBatch=\{5\}/);
  assert.match(drawer, /windowSize=\{9\}/);
  assert.match(drawer, /snapToInterval=/);
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');
  const carousel = readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');
  assert.match(photo, /useVenuePhotoVisibility/);
  assert.match(photo, /<VenuePhotoCarousel/);
  assert.match(carousel, /cachePolicy="memory"/);
  assert.match(carousel, /Image\.prefetch\(uri, 'memory'\)/);
  assert.match(photo, /transition = 160/);
  assert.match(photo, /transition=\{transition\}/);
  assert.doesNotMatch(photo, /requestedPhotoUris/);
  assert.doesNotMatch(photo, /firstPartyGallery = Boolean\(venue.promoted \|\| venue.banging/);
});

test('discovery keeps rows mounted and preloads adjacent photos only for visible cards', () => {
  const screen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');
  const carousel = readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');
  const discoveryCard = readFileSync(new URL('../components/DiscoverVenueCard.tsx', import.meta.url), 'utf8');
  assert.match(screen, /removeClippedSubviews=\{false\}[\s\S]{0,80}windowSize=\{9\}/);
  assert.match(photo, /photoVisibilitySurface/);
  assert.match(carousel, /cachePolicy="memory"/);
  assert.match(discoveryCard, /prefetchAdjacentPhotos=\{activitySurface === 'discovery'\}/);
});

test('Banging, Discovery and Planner share the memory-ready photo carousel', () => {
  const card = readFileSync(new URL('../components/VenueCard.tsx', import.meta.url), 'utf8');
  const discoveryCard = readFileSync(new URL('../components/DiscoverVenueCard.tsx', import.meta.url), 'utf8');
  const planner = readFileSync(new URL('../components/PandaPlannerSheet.tsx', import.meta.url), 'utf8');
  const carousel = readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');
  assert.match(card, /<VenuePhoto/);
  assert.match(discoveryCard, /<VenuePhoto/);
  assert.match(planner, /<VenuePhoto/);
  assert.match(carousel, /horizontal[\s\S]{0,80}pagingEnabled/);
  assert.match(carousel, /Photo \$\{selectedIndex \+ 1\} of \$\{photos\.length\}/);
  assert.match(carousel, /Image\.prefetch\(uri, 'memory'\)/);
  assert.match(card, /prefetchAdjacentPhotos=\{Boolean\(activitySurface\)\}/);
  assert.match(discoveryCard, /prefetchAdjacentPhotos=\{activitySurface === 'discovery'\}/);
  assert.match(planner, /maxDimension=\{320\}/);
  assert.doesNotMatch(planner, /prefetchAdjacentPhotos/);
});

test('Discovery requests another page at the visible end and fills short lists', () => {
  const base = { viewportHeight: 800, hasCursor: true, busy: false };
  assert.equal(shouldLoadMoreDiscoveryPage({ ...base, distanceFromEnd: 300 }), true);
  assert.equal(shouldLoadMoreDiscoveryPage({ ...base, distanceFromEnd: 500 }), false);
  assert.equal(shouldLoadMoreDiscoveryPage({ ...base, distanceFromEnd: -180 }), true);
  assert.equal(shouldLoadMoreDiscoveryPage({ ...base, distanceFromEnd: 0, busy: true }), false);
  assert.equal(shouldLoadMoreDiscoveryPage({ ...base, distanceFromEnd: 0, hasCursor: false }), false);
  assert.equal(shouldLoadMoreDiscoveryPage({ ...base, distanceFromEnd: 0, viewportHeight: 0 }), false);
});
