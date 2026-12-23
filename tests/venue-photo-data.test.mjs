import assert from 'node:assert/strict';
import test from 'node:test';
import {
  safeStayPhotoSources,
  safeVenuePhotoData,
  safeVenuePhotoLimit,
} from '../utils/venue-photo-data.ts';

test('legacy venue records without photo collections do not throw or claim photos', () => {
  const safe = safeVenuePhotoData({
    id: 'legacy-place',
    name: 'Legacy place',
    photoAttributions: undefined,
    photoNames: undefined,
    photoUris: undefined,
  });

  assert.deepEqual(safe.photoAttributions, []);
  assert.deepEqual(safe.photoNames, []);
  assert.deepEqual(safe.photoUris, []);
  assert.equal(safeVenuePhotoLimit(safe), 0);
});

test('malformed photo collections are filtered and photo counts stay capped', () => {
  const safe = safeVenuePhotoData({
    id: 'mixed-place',
    name: 'Mixed place',
    photoAttributions: ['Verified photographer', null],
    photoNames: [null, { name: 'photo-name', attribution: 'Google' }, { name: 3, attribution: 'bad' }],
    photoUris: [null, { uri: '', attribution: '' }, { uri: 'https://images.example/photo.jpg' }],
    photoCount: 99,
  });

  assert.deepEqual(safe.photoAttributions, ['Verified photographer']);
  assert.deepEqual(safe.photoNames, [{ name: 'photo-name', attribution: 'Google' }]);
  assert.deepEqual(safe.photoUris, [{ uri: 'https://images.example/photo.jpg', attribution: '' }]);
  assert.equal(safeVenuePhotoLimit(safe), 10);
});

test('Stay galleries retain Expedia images alongside named Google photos', () => {
  const sources = safeStayPhotoSources({
    id: 'expedia:hotel-123',
    name: 'Hotel example',
    category: 'Stay',
    source: 'expedia',
    photoUris: [
      { uri: 'https://images.trvl-media.com/front.jpg', attribution: 'Expedia' },
      { uri: 'https://images.trvl-media.com/room.jpg', attribution: 'Expedia' },
    ],
    photoName: 'places/hotel/photos/cover',
    photoNames: [
      { name: 'places/hotel/photos/cover', attribution: 'Google' },
      { name: 'places/hotel/photos/lobby', attribution: 'Google' },
    ],
    photoAttributions: ['Google'],
    photoCount: 4,
  });

  assert.deepEqual(sources, [
    { kind: 'uri', uri: 'https://images.trvl-media.com/front.jpg', attribution: 'Expedia' },
    { kind: 'uri', uri: 'https://images.trvl-media.com/room.jpg', attribution: 'Expedia' },
    { kind: 'google', name: 'places/hotel/photos/cover', index: 0, attribution: 'Google' },
    { kind: 'google', name: 'places/hotel/photos/lobby', index: 1, attribution: 'Google' },
  ]);
  assert.deepEqual(safeStayPhotoSources({
    category: 'Restaurant',
    photoUris: [{ uri: 'https://images.trvl-media.com/not-a-stay.jpg', attribution: 'Expedia' }],
  }), []);
  assert.deepEqual(safeStayPhotoSources({
    category: 'Stay',
    source: 'google_places',
    photoUris: [{ uri: 'https://panda.example/api/partner/venues/hotel/photos/0/image', attribution: 'Google' }],
    photoNames: [{ name: 'places/hotel/photos/cover', attribution: 'Google' }],
  }).map(photo => photo.kind), ['uri']);
});
