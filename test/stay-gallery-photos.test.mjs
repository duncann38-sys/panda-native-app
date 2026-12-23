import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { normalizeStayGalleryPhotos } from '../utils/stay-gallery-photos.ts';

test('Stay gallery accepts multiple Panda-hosted Google photos and limits the count', () => {
  const photos = normalizeStayGalleryPhotos({
    photos: [
      { path: '/api/partner/venues/place-123/photos/0/image', attribution: [{ displayName: 'Google' }] },
      { path: '/api/partner/venues/place-123/photos/1/image', attribution: 'Google Places' },
      { path: '/api/partner/venues/place-123/photos/1/image', attribution: 'Duplicate' },
      { path: 'https://external.example/photo.jpg', attribution: 'External' },
      ...Array.from({ length: 12 }, (_, index) => ({
        path: `/api/partner/venues/place-123/photos/${index + 2}/image`,
      })),
    ],
  }, 'https://panda.example/', 'place-123', 'Hotel example');

  assert.equal(photos.length, 10);
  assert.equal(photos[0].uri, 'https://panda.example/api/partner/venues/place-123/photos/0/image');
  assert.equal(photos[0].attribution, 'Google');
  assert.equal(photos[1].attribution, 'Google Places');
  assert.ok(photos.every(photo => photo.uri.startsWith('https://panda.example/api/')));
});

test('Stay gallery rejects photos that belong to a different venue', () => {
  const photos = normalizeStayGalleryPhotos({
    photos: [
      { path: '/api/partner/venues/other-place/photos/0/image' },
      { path: '/api/place-photo?name=places/hotel/photos/photo-1' },
    ],
  }, 'https://panda.example', 'place-123', 'Hotel example');

  assert.deepEqual(photos.map(photo => photo.uri), [
    'https://panda.example/api/place-photo?name=places/hotel/photos/photo-1',
  ]);
});

test('only Google-sourced Stay galleries fetch additional photos inside Panda', () => {
  const screen = readFileSync(new URL('../app/stay/photos/[id].tsx', import.meta.url), 'utf8');
  assert.match(screen, /venue\.category !== 'Stay'/);
  assert.match(screen, /venue\.source !== 'google_places'/);
  assert.match(screen, /venue\.photoUris\?\.length/);
  assert.match(screen, /\/photos\?limit=10/);
  assert.match(screen, /rememberStayPhotoVenue\(nextVenue\)/);
});
