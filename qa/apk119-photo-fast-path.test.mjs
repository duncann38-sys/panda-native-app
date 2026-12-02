import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const discovery = read('../app/(tabs)/index.tsx');
const photo = read('../components/VenuePhoto.tsx');
const card = read('../components/VenueCard.tsx');
const venue = read('../app/venue/[id].tsx');
const gallery = read('../components/VenueGallery.tsx');

test('live search forwards fresh Google photo names to cards and venue hero', () => {
  assert.ok(discovery.includes('photoNames?: Array<{ name: string; attribution: string }>'));
  assert.ok(discovery.includes('const photoNames = Array.isArray(record.photoNames)'));
  assert.ok(discovery.includes('photoName: stringValue(record.photoName) || photoNames[0]?.name'));
  assert.ok(discovery.includes('photoNames: result.photoNames'));
  assert.ok(discovery.includes('(!result.photoName && !result.photoNames?.length)'));
  assert.ok(venue.includes('venuePhotosFor(venue, true, 1200)'));
});

test('photo references are not persisted and image bytes remain uncached', () => {
  assert.ok(discovery.includes('.map(withoutCachedGooglePhotoReferences)'));
  assert.ok(photo.includes('cachePolicy="none"'));
  assert.ok(photo.includes('transition={preferDirectPhotoNames ? 0 : transition}'));
});

test('compact Banging cards use a 400px image and matching placeholder', () => {
  assert.ok(card.includes('maxDimension={compact ? 400 : 900}'));
  assert.ok(card.includes('photoBackgroundColor={editorial ? venueCardPalette.row : colors.secondary}'));
  assert.ok(photo.includes('const photoBackground = photoBackgroundColor ?? colors.card'));
});

test('client discovery limit matches the server allowance', () => {
  assert.ok(discovery.includes('const DISCOVERY_REQUESTS_PER_WINDOW = 120;'));
});

test('the live venue route uses the dark full-screen gallery on demand', () => {
  assert.ok(venue.includes('<VenueGallery'));
  assert.ok(venue.includes('venuePhotosFor(venue, true, 1600)'));
  assert.ok(venue.includes('onIndexChange={setGalleryActive}'));
  assert.ok(gallery.includes('backgroundColor: colors.green950'));
  assert.ok(gallery.includes('cachePolicy="none"'));
  assert.ok(gallery.includes('visible && photoIndex === activeIndex'));
  assert.ok(gallery.includes('accessibilityLabel="Close gallery"'));
  assert.ok(gallery.includes('Photo by ${credit}'));
  assert.doesNotMatch(venue, /function PhotoGallery/);
});
    