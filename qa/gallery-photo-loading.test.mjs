import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { shouldLoadGalleryPhoto } from '../utils/gallery-photo-loading.ts';

test('gallery requests only the photo the user is viewing', () => {
  assert.equal(shouldLoadGalleryPhoto(0, 0), true);
  assert.equal(shouldLoadGalleryPhoto(1, 0), false);
  assert.equal(shouldLoadGalleryPhoto(2, 0), false);
  assert.equal(shouldLoadGalleryPhoto(1, 1), true);
});

test('hero swiper does not retain or prefetch photo references', () => {
  const screen = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(screen, /requestedPhotoUris/);
  assert.doesNotMatch(screen, /fallbackPhotoUris/);
  assert.doesNotMatch(screen, /photos\.forEach[\s\S]{0,160}shouldLoadGalleryPhoto/);
  assert.match(screen, /const loadPhoto = shouldLoadGalleryPhoto\(index, activeIndex\)/);
  assert.match(screen, /<SwiperImage[\s\S]*?cachePolicy="none"/);
});
