import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completeGalleryPhotoLoad,
  createGalleryTransition,
  failGalleryPhotoLoad,
  gallerySwipeTargetIndex,
  requestGalleryPhoto,
  selectedGalleryPhotoIndex,
  visibleGalleryPhotoIndex,
} from '../utils/gallery-transition.ts';
import { readFileSync } from 'node:fs';

test('a deliberate horizontal swipe starts one adjacent photo request', () => {
  assert.equal(gallerySwipeTargetIndex(1, -24, 4), null);
  assert.equal(gallerySwipeTargetIndex(1, -50, 4), 2);
  assert.equal(gallerySwipeTargetIndex(1, 50, 4), 0);
  assert.equal(gallerySwipeTargetIndex(0, 50, 4), null);
  assert.equal(gallerySwipeTargetIndex(3, -60, 4), null);

  const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');
  assert.match(gallery, /onPanResponderMove:[\s\S]{0,500}gallerySwipeTargetIndex/);
  assert.match(gallery, /requestedSwipeTarget\.current === target/);
});

test('the currently shown photo stays visible while the selected photo loads', () => {
  const initial = createGalleryTransition(0);
  const pending = requestGalleryPhoto(initial, 1, 4);
  assert.equal(visibleGalleryPhotoIndex(pending), 0);
  assert.equal(selectedGalleryPhotoIndex(pending), 1);
  assert.equal(pending.pendingSlot, 1);

  const shown = completeGalleryPhotoLoad(pending, 1, 1, pending.requestIds[1]);
  assert.equal(visibleGalleryPhotoIndex(shown), 1);
  assert.equal(shown.photoIndexes[0], 0);
  assert.equal(shown.pendingSlot, null);
});

test('rapid swipes replace only the pending target and ignore stale loads', () => {
  const first = requestGalleryPhoto(createGalleryTransition(0), 1, 4);
  const second = requestGalleryPhoto(first, 2, 4);
  assert.equal(visibleGalleryPhotoIndex(second), 0);
  assert.equal(selectedGalleryPhotoIndex(second), 2);
  assert.equal(completeGalleryPhotoLoad(second, 1, 1, first.requestIds[1]), second);

  const shown = completeGalleryPhotoLoad(second, 1, 2, second.requestIds[1]);
  assert.equal(visibleGalleryPhotoIndex(shown), 2);

  const returned = requestGalleryPhoto(first, 0, 4);
  assert.equal(visibleGalleryPhotoIndex(returned), 0);
  assert.equal(returned.pendingSlot, null);
  assert.equal(returned.photoIndexes[1], null);
});

test('a recently displayed adjacent photo is reused without another request', () => {
  const pending = requestGalleryPhoto(createGalleryTransition(0), 1, 4);
  const shown = completeGalleryPhotoLoad(pending, 1, 1, pending.requestIds[1]);
  const returned = requestGalleryPhoto(shown, 0, 4);

  assert.equal(returned.visibleSlot, 0);
  assert.equal(returned.pendingSlot, null);
  assert.equal(returned.requestIds[0], shown.requestIds[0]);
  assert.equal(returned.photoIndexes[1], 1);
});

test('failed selected photos leave the previous photo visible and can be retried', () => {
  const pending = requestGalleryPhoto(createGalleryTransition(0), 1, 3);
  const failed = failGalleryPhotoLoad(pending, 1, 1, pending.requestIds[1]);
  assert.equal(visibleGalleryPhotoIndex(failed), 0);
  assert.equal(selectedGalleryPhotoIndex(failed), 0);
  assert.equal(failed.photoIndexes[1], null);
  assert.equal(requestGalleryPhoto(failed, 1, 3).pendingSlot, 1);

  const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');
  assert.match(gallery, /cachePolicy="memory"/);
  assert.match(gallery, /Image\.prefetch\(uri, 'memory'\)/);
  assert.match(gallery, /photoViewerBackground/);
  assert.doesNotMatch(gallery, /Loading next photo/);
});

test('the venue hero opens a simple dot-led viewer with the same photo source', () => {
  const detail = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');

  assert.match(detail, /const photos = useMemo[\s\S]{0,140}venuePhotosFor\(venue, true, 1200\)/);
  assert.match(detail, /photos=\{photos\}/);
  assert.match(detail, /onOpen=\{openGallery\}/);
  assert.doesNotMatch(detail, /galleryPhotos|setGalleryActive/);
  assert.doesNotMatch(gallery, /<Modal\b/);
  assert.match(gallery, /photoUriAtSize\(sourceUri, 1200\)/);
  assert.match(gallery, /contentFit=\{expanded \? 'contain' : 'cover'\}/);
  assert.match(gallery, /cachePolicy="memory"/);
  assert.match(gallery, /Image\.prefetch\(uri, 'memory'\)/);
  assert.match(gallery, /photoUriAtSize\(photo\.uri, 1200\)/);
  assert.match(gallery, /if \(photoIndex === null\) return null;/);
  assert.match(gallery, /if \(!visible && slot !== transitionState\.visibleSlot\) return null;/);
  assert.match(gallery, /onStartShouldSetPanResponder: \(\) => true/);
  assert.match(gallery, /if \(!visible && Math\.abs\(gesture\.dx\) < 18[\s\S]{0,80}onOpen\(\)/);
  assert.match(gallery, /testID="gallery-pagination"/);
  assert.match(gallery, /testID=\{`gallery-photo-dot-\$\{index\}`\}/);
  assert.match(gallery, /testID="gallery-photo-attribution"/);
  assert.doesNotMatch(gallery, /gallery-previous|gallery-next|styles\.venueName|styles\.counter/);
});

test('loading another photo keeps the displayed image mounted', () => {
  const current = createGalleryTransition(0);
  const pending = requestGalleryPhoto(current, 1, 4);
  const displayedSlot = current.visibleSlot;

  assert.equal(pending.visibleSlot, displayedSlot);
  assert.equal(pending.requestIds[displayedSlot], current.requestIds[displayedSlot]);

  const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');
  assert.match(gallery, /key=\{`gallery-slot-\$\{slotIndex\}-\$\{requestId\}-\$\{retryKeys\[slotIndex\]\}`\}/);
  assert.ok(!gallery.includes('key={`gallery-slot-${slot}-${requestId}-${retryKey}`}'));
});
