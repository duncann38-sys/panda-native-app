import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { getBangingPhotoFallbackUris, getBangingPhotoUri } from '../utils/banging-photo-urls.ts';

const api = 'https://api.panda.example';
const venueId = 'ChIJbangingPlace123';
const photoName = 'places/ChIJbangingPlace123/photos/current-photo';

test('organic Banging cards use the photo name already returned with the venue', () => {
  assert.equal(
    getBangingPhotoUri(api, venueId, 0, photoName, true),
    `${api}/api/place-photo?name=${encodeURIComponent(photoName)}&max=900`,
  );
});

test('promoted and non-Banging cards keep the existing place-ID image route', () => {
  const expected = `${api}/api/partner/venues/${venueId}/photos/0/image`;
  assert.equal(getBangingPhotoUri(api, venueId, 0, photoName, false), expected);
  assert.equal(getBangingPhotoUri(api, venueId, 0, undefined, true), expected);
});

test('expired direct photo names fall back to the place-ID route, without duplicate URLs', () => {
  const route = `/api/partner/venues/${venueId}/photos/0/image`;
  assert.deepEqual(getBangingPhotoFallbackUris(api, venueId, route), [`${api}${route}`]);
  assert.deepEqual(getBangingPhotoFallbackUris(api, venueId), [`${api}${route}`]);
});

test('the faster path and no-fade behavior are limited to non-promoted Banging cards', () => {
  const card = readFileSync(new URL('../components/VenueCard.tsx', import.meta.url), 'utf8');
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');
  assert.match(card, /preferDirectPhotoNames=\{editorial && venue\.banging && !venue\.promoted && !venue\.premium\}/);
  assert.match(photo, /transition=\{preferDirectPhotoNames \? 0 : 180\}/);
  assert.match(photo, /const useDirectPhotoNamesNow = preferDirectPhotoNames && galleryIndex === null/);
  assert.match(photo, /if \(preferDirectPhotoNames && venue\.photoNames\?\.length\)/);
  assert.match(photo, /backgroundColor: preferDirectPhotoNames \? colors\.card : colors\.secondary/);
});
