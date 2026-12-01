import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { getBangingPhotoFallbackUris, getBangingPhotoUri } from '../utils/banging-photo-urls.ts';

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
  const expected = `${api}/api/partner/venues/${venueId}/photos/0/image`;
  assert.equal(getBangingPhotoUri(api, venueId, 0, photoName, false), expected);
  assert.equal(getBangingPhotoUri(api, venueId, 0, undefined, true), expected);
});

test('expired photo references fall back without duplicate image requests', () => {
  const route = `/api/partner/venues/${venueId}/photos/0/image`;
  assert.deepEqual(getBangingPhotoFallbackUris(api, venueId, route), [`${api}${route}`]);
  assert.deepEqual(getBangingPhotoFallbackUris(api, venueId), [`${api}${route}`]);
});

test('the fast photo path has no fade and uses the card surface while loading', () => {
  const card = readFileSync(new URL('../components/VenueCard.tsx', import.meta.url), 'utf8');
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');
  assert.match(card, /preferDirectPhotoNames=\{editorial && venue\.banging && !venue\.promoted && !venue\.premium\}/);
  assert.match(photo, /transition=\{preferDirectPhotoNames \? 0 : transition\}/);
  assert.match(photo, /venuePhotosFor\(venue \?\? venueId, preferDirectPhotoNames\)/);
  assert.match(photo, /const photoBackground = preferDirectPhotoNames \? colors\.card : colors\.secondary/);
});
