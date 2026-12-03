import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const discovery = read('../app/(tabs)/index.tsx');
const photo = read('../components/VenuePhoto.tsx');
const carousel = read('../components/VenuePhotoCarousel.tsx');
const card = read('../components/VenueCard.tsx');
const venue = read('../app/venue/[id].tsx');
const gallery = read('../components/VenueGallery.tsx');

test('live search forwards fresh Google photo names to cards and venue hero', () => {
  assert.ok(discovery.includes('photoNames?: Array<{ name: string; attribution: string }>'));
  assert.ok(discovery.includes('const photoNames = Array.isArray(record.photoNames)'));
  assert.ok(discovery.includes('photoName: stringValue(record.photoName) || photoNames[0]?.name'));
  assert.ok(discovery.includes('photoNames: result.photoNames'));
  assert.ok(discovery.includes('hasUsableSearchPageIdentity(result)'));
  assert.ok(venue.includes('venuePhotosFor(venue, true, 1200)'));
});

test('card and viewer photo bytes stay in memory while photo references stay transient', () => {
  assert.ok(discovery.includes('.map(withoutCachedGooglePhotoReferences)'));
  assert.ok(photo.includes('<VenuePhotoCarousel'));
  assert.ok(carousel.includes('cachePolicy="memory"'));
  assert.ok(carousel.includes("Image.prefetch(uri, 'memory')"));
  assert.ok(gallery.includes('cachePolicy="memory"'));
  assert.ok(gallery.includes("Image.prefetch(uri, 'memory')"));
  assert.ok(gallery.includes('photoUriAtSize(photo.uri, 1200)'));
  assert.ok(venue.includes('cachePolicy="none"'));
  assert.ok(photo.includes('transition = 160'));
  assert.ok(photo.includes('transition={transition}'));
});

test('venue cards use a 400px image and matching placeholder', () => {
  assert.ok(card.includes('maxDimension={400}'));
  assert.ok(card.includes("backgroundColor: 'transparent'"));
  assert.ok(photo.includes("const photoBackground = 'transparent'"));
});

test('client discovery limit matches the server allowance', () => {
  assert.ok(discovery.includes('const DISCOVERY_REQUESTS_PER_WINDOW = 120;'));
});

test('the live venue route expands the mounted hero into the full-screen gallery', () => {
  assert.ok(venue.includes('<VenueGallery'));
  assert.ok(venue.includes('venuePhotosFor(venue, true, 1200)'));
  assert.ok(venue.includes('photos={photos}'));
  assert.ok(venue.includes('onOpen={openGallery}'));
  assert.ok(venue.includes('key={venue.id}'));
  assert.ok(gallery.includes("backgroundColor: 'transparent'"));
  assert.ok(gallery.includes('cachePolicy="memory"'));
  assert.ok(gallery.includes("Image.prefetch(uri, 'memory')"));
  assert.ok(gallery.includes('photoUriAtSize(photo.uri, 400)'));
  assert.ok(gallery.includes("contentFit={expanded ? 'contain' : 'cover'}"));
  assert.ok(gallery.includes('testID="gallery-photo-underlay"'));
  assert.ok(gallery.includes('pagingEnabled'));
  assert.ok(!gallery.includes('expandProgress'));
  assert.ok(!gallery.includes('<Modal'));
  assert.ok(gallery.includes('accessibilityLabel="Close gallery"'));
  assert.ok(gallery.includes('Photo by ${credit}'));
  assert.doesNotMatch(venue, /function PhotoGallery/);
});
    