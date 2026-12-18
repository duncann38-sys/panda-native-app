import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  derivePandaMeArea,
  extractUkPostcodeArea,
  sanitizeFavouriteVenueForDisplay,
} from '../utils/panda-me-area.ts';

test('derivePandaMeArea extracts the real UK postcode from venue address and overrides mismatched SW8', () => {
  assert.equal(extractUkPostcodeArea("197 King's Rd, London SW3 5EQ, UK"), 'SW3');
  assert.equal(derivePandaMeArea("197 King's Rd, London SW3 5EQ, UK", 'SW8'), 'SW3');
  assert.equal(derivePandaMeArea("197 King's Rd, London SW3 5EQ, UK", 'Chelsea'), 'Chelsea');
  assert.equal(derivePandaMeArea('1 RiverLight Quay, Nine Elms Ln, London SW11 8AL, UK', ''), 'SW11');
  assert.equal(derivePandaMeArea('', 'Mayfair'), 'Mayfair');
  assert.equal(derivePandaMeArea('', 'Nearby'), '');
});

test('sanitizeFavouriteVenueForDisplay strips Travel details unavailable without affecting valid times', () => {
  const unavailable = sanitizeFavouriteVenueForDisplay({
    id: 'v1',
    name: 'Test Venue',
    walkingTime: 'Travel details unavailable',
  });
  assert.equal(unavailable.walkingTime, '');

  const valid = sanitizeFavouriteVenueForDisplay({
    id: 'v2',
    name: 'Test Venue 2',
    walkingTime: '6 min walk',
  });
  assert.equal(valid.walkingTime, '6 min walk');
});

test('Panda Me hydrates Circle Pulse and Shared Plan photos and removes hardcoded SW8 prefill', () => {
  const pandaMe = readFileSync(new URL('../app/(tabs)/panda-me.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(pandaMe, /if \(liveArea && !venueNeighborhood\) setVenueNeighborhood\(liveArea\)/);
  assert.match(pandaMe, /setVenueNeighborhood\(preset \? derivePandaMeArea\(preset\.fullAddress, preset\.neighborhood\) : ''\)/);
  assert.match(pandaMe, /const derivedArea = derivePandaMeArea\(venue\.fullAddress, venue\.neighborhood\)/);
  assert.match(pandaMe, /item\.venue\.source === 'openstreetmap'/);
  assert.match(pandaMe, /failedCirclePulsePhotos/);
  assert.match(pandaMe, /sanitizeFavouriteVenueForDisplay\(venue\)/);

  const messagesSheet = readFileSync(new URL('../components/PandaMessagesSheet.tsx', import.meta.url), 'utf8');
  assert.match(messagesSheet, /function SharedPlanMessageCard/);
  assert.match(messagesSheet, /derivePandaMeArea\(plan\.venueAddress, plan\.neighborhood\)/);
  assert.match(messagesSheet, /sharedPlanPhotoScrim/);
  assert.match(messagesSheet, /onError=\{\(\) => setImageFailed\(true\)\}/);
});
