import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { pandaRatingMarks } from '../utils/panda-rating.ts';
import { PHOTO_LOAD_TIMEOUT_MS, PHOTO_VISIBILITY_START_FALLBACK_MS, photoLoadTimeoutAction } from '../utils/photo-load-recovery.ts';

test('panda rating marks use adult pandas for full points and a baby for the nearest half', () => {
  assert.deepEqual(pandaRatingMarks('4.4'), { adultCount: 4, hasBaby: true });
  assert.deepEqual(pandaRatingMarks('4.5'), { adultCount: 4, hasBaby: true });
  assert.deepEqual(pandaRatingMarks('4.8'), { adultCount: 5, hasBaby: false });
  assert.deepEqual(pandaRatingMarks('3.0'), { adultCount: 3, hasBaby: false });
  assert.deepEqual(pandaRatingMarks('not a rating'), { adultCount: 0, hasBaby: false });
});

test('photo timeouts switch to one alternate URL, then fail without a retry loop', () => {
  assert.equal(PHOTO_LOAD_TIMEOUT_MS, 9000);
  assert.equal(PHOTO_VISIBILITY_START_FALLBACK_MS, 700);
  assert.equal(photoLoadTimeoutAction(true, false), 'fallback');
  assert.equal(photoLoadTimeoutAction(true, true), 'fail');
  assert.equal(photoLoadTimeoutAction(false, false), 'fail');
});

test('venue ratings and visible photo surfaces expose panda marks and loading states', () => {
  const detail = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  const carousel = readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');
  const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');
  const discovery = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(detail, /PANDA_RATING_ADULT/);
  assert.match(detail, /PANDA_RATING_BABY/);
  assert.doesNotMatch(detail, /[★☆]/);
  assert.match(photo, /visibilityFallbackKey === visibilityKey/);
  assert.match(photo, /PHOTO_VISIBILITY_START_FALLBACK_MS/);
  assert.match(photo, /Math\.min\(maxDimension, 320\)/);
  assert.match(carousel, /venue-photo-loading-/);
  assert.match(gallery, /gallery-photo-loading-/);
  assert.match(discovery, /discovery-initial-batch-loading/);
});
