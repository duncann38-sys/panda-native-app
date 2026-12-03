import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { getBangingPhotoFallbackUris, getBangingPhotoUri } from '../utils/banging-photo-urls.ts';
import { safeVenuePhotoRequestLimit, withoutCachedGooglePhotoReferences } from '../utils/venue-photo-data.ts';

const api = 'https://api.panda.example';
const venueId = 'ChIJbangingPlace123';
const photoName = 'places/ChIJbangingPlace123/photos/current-photo';

test('organic Banging cards use their current Google photo reference', () => {
  assert.equal(
    getBangingPhotoUri(api, venueId, 0, photoName, true),
    `${api}/api/place-photo?name=${encodeURIComponent(photoName)}&max=900`,
  );
});

test('promoted and non-Banging cards keep the place-ID image route', () => {
  const expected = `${api}/api/partner/venues/${venueId}/photos/0/image?max=900`;
  assert.equal(getBangingPhotoUri(api, venueId, 0, photoName, false), expected);
  assert.equal(getBangingPhotoUri(api, venueId, 0, undefined, true), expected);
});

test('expired photo references fall back without duplicate image requests', () => {
  const route = `/api/partner/venues/${venueId}/photos/0/image`;
  assert.deepEqual(getBangingPhotoFallbackUris(api, venueId, route), [`${api}${route}?max=900`]);
  assert.deepEqual(getBangingPhotoFallbackUris(api, venueId), [`${api}${route}?max=900`]);
  assert.deepEqual(getBangingPhotoFallbackUris(api, venueId, route, 1600), [`${api}${route}?max=1600`]);
  assert.deepEqual(
    getBangingPhotoFallbackUris(api, venueId, `${route}?max=600`),
    [`${api}${route}?max=900`],
  );
});

test('card previews use memory cache and prefetch adjacent photos when enabled', () => {
  const card = readFileSync(new URL('../components/VenueCard.tsx', import.meta.url), 'utf8');
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');
  const carousel = readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');
  assert.match(card, /preferDirectPhotoNames=\{editorial && venue\.banging && !venue\.promoted && !venue\.premium\}/);
  assert.match(photo, /venuePhotosFor\(venue \?\? venueId, preferDirectPhotoNames, maxDimension\)/);
  assert.match(photo, /safeVenuePhotoRequestLimit\(venue\)/);
  assert.match(photo, /getBangingPhotoFallbackUris\(PANDA_PRODUCTION_API, venue\.id/);
  assert.match(photo, /<VenuePhotoCarousel/);
  assert.match(carousel, /cachePolicy="memory"/);
  assert.match(carousel, /Image\.prefetch\(uri, 'memory'\)/);
  assert.match(carousel, /prefetchAdjacentPhotos = false/);
  assert.match(card, /prefetchAdjacentPhotos=\{Boolean\(activitySurface\)\}/);
  assert.match(photo, /prefetchAdjacentPhotos=\{prefetchAdjacentPhotos\}/);
  assert.match(photo, /const photoBackground = photoBackgroundColor \?\? colors\.card/);
  assert.doesNotMatch(photo, /PANDA_PARTNER_ACTIVITY_API/);
});

test('venue cards use 400px photos and the detail hero uses live photo names directly', () => {
  const card = readFileSync(new URL('../components/VenueCard.tsx', import.meta.url), 'utf8');
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');
  const detail = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  assert.match(card, /maxDimension=\{400\}/);
  assert.match(photo, /venuePhotosFor\(venue \?\? venueId, preferDirectPhotoNames, maxDimension\)/);
  assert.match(detail, /venuePhotosFor\(venue, true, 1200\)/);
});

test('cards with a valid Place ID can load a current photo without stored metadata', () => {
  assert.equal(safeVenuePhotoRequestLimit({ id: venueId, source: 'google_places' }), 1);
  assert.equal(safeVenuePhotoRequestLimit({ id: 'osm:12345', source: 'openstreetmap' }), 0);
});

test('saved venue data drops expiring Google photo references', () => {
  const saved = withoutCachedGooglePhotoReferences({
    photoName, photoNames: [{ name: photoName, attribution: 'Google' }], photoUris: [{ uri: 'https://example.com/photo', attribution: '' }],
    photoAttributions: ['Google'], photoAttribution: 'Google', photoCount: 4, primaryPhotoPath: '/api/partner/venues/x/photos/0/image', id: venueId,
  });
  assert.equal(saved.photoName, undefined);
  assert.deepEqual(saved.photoNames, []);
  assert.deepEqual(saved.photoUris, []);
  assert.deepEqual(saved.photoAttributions, []);
  assert.equal(saved.photoAttribution, undefined);
  assert.equal(saved.photoCount, 0);
  assert.equal(saved.primaryPhotoPath, undefined);
  assert.doesNotMatch(JSON.stringify(saved), /current-photo|primaryPhotoPath/);
});

test('nearby and Banging caches retain venue data but omit photo references', () => {
  const nearby = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const banging = readFileSync(new URL('../utils/banging-area-search.ts', import.meta.url), 'utf8');
  assert.match(nearby, /normalizeDiscoveryVenueList\(value\.venues\)[\s\S]*?map\(withoutCachedGooglePhotoReferences\)/);
  assert.match(nearby, /venues: value\.venues\.map\(withoutCachedGooglePhotoReferences\)/);
  assert.match(banging, /results: liveArea\.results\.map\(withoutCachedGooglePhotoReferences\)/);
  assert.match(banging, /cache: 'no-store'/);
});

test('detail photo errors fall back to a fresh Place-ID image route', () => {
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');
  const detail = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  assert.ok(photo.includes('fallbackUri?: string'));
  assert.ok(photo.includes('/photos/${index}/image?max=${maxDimension}'));
  assert.ok(detail.includes('photo.fallbackUri'));
  assert.ok(detail.includes('function SwiperImage('));
  assert.ok(detail.includes('setUsingFallback(true)'));
  assert.ok(detail.includes('photoUriAtSize(sourceUri, dimension)'));
  assert.ok(detail.includes('cachePolicy="none"'));
});

test('Banging snap keeps card photos attached without applying press scale', () => {
  const drawer = readFileSync(new URL('../components/BangingDrawer.tsx', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../components/VenueCard.tsx', import.meta.url), 'utf8');
  const carousel = readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');
  assert.match(drawer, /removeClippedSubviews=\{false\}/);
  assert.match(card, /pressed && !compactPreview && styles\.pressed/);
  assert.match(carousel, /source=\{\{ uri \}\}/);
  assert.match(carousel, /recyclingKey=\{`\$\{venueName\}-\$\{index\}`\}/);
});


test('AI and detail viewer photos use high resolution without disk caching', () => {
  const ai = readFileSync(new URL('../app/ai.tsx', import.meta.url), 'utf8');
  const detail = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');
  assert.match(ai, /api\/place-photo\?name=\$\{encodeURIComponent\(venue\.photoName\)\}&max=600/);
  assert.match(ai, /cachePolicy="none"[\s\S]*?priority="high"/);
  assert.match(detail, /const dimension = contentFit === 'contain' \? 1600 : 1200/);
  assert.match(detail, /photoUriAtSize\(sourceUri, dimension\)/);
  assert.match(detail, /cachePolicy="none"/);
  assert.match(gallery, /photoUriAtSize\(photo\.uri, 1200\)/);
  assert.match(gallery, /photoUriAtSize\(photo\.uri, 400\)/);
  assert.match(gallery, /cachePolicy="memory"/);
  assert.match(gallery, /Image\.prefetch\(uri, 'memory'\)/);
  assert.match(gallery, /backgroundColor: expanded \? colors\.photoViewerBackground : colors\.green950/);
  assert.match(gallery, /pagingEnabled/);
  assert.doesNotMatch(gallery, /expandProgress|withTiming|interpolate/);
  assert.match(gallery, /Photo by \$\{credit\}/);
  assert.doesNotMatch(gallery, /requestedPhotoUris|cachePolicy="disk"|memory-disk/);
  assert.doesNotMatch(gallery, /blurRadius/);
});
