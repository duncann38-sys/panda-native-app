import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { airbnbSearchUrl, stayBookingDestination } from '../utils/stay-booking.ts';

const baseStay = {
  id: 'hotel-1',
  name: 'The Example Hotel',
  fullAddress: '12 River Road, London SW8',
  neighborhood: 'Nine Elms',
  mapsUri: 'https://www.google.com/maps/place/example',
  website: 'https://examplehotel.co.uk/rooms',
};

test('stay booking uses the property site when Google provides one', () => {
  assert.deepEqual(stayBookingDestination(baseStay), {
    url: 'https://examplehotel.co.uk/rooms',
    source: 'property',
  });
});

test('stay booking falls back to a room search when there is no property booking site', () => {
  const destination = stayBookingDestination({ ...baseStay, website: baseStay.mapsUri });
  assert.equal(destination.source, 'booking_search');
  assert.ok(destination.url.startsWith('https://www.booking.com/searchresults.html?ss='));
  assert.match(destination.url, /The%20Example%20Hotel/);
});

test('Airbnb action opens an area search rather than inventing Panda listings', () => {
  assert.equal(airbnbSearchUrl('Battersea, London'), 'https://www.airbnb.com/s/Battersea%2C%20London/homes');
});

test('Stays has its own room-first result and booking details screen', () => {
  const screen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../components/StaySuggestionRow.tsx', import.meta.url), 'utf8');
  const detail = readFileSync(new URL('../app/stay/[id].tsx', import.meta.url), 'utf8');
  assert.match(screen, /label: 'Stays'.*bed-outline/s);
  assert.match(screen, /<StaySuggestionRow/);
  assert.match(screen, /airbnbSearchUrl\(airbnbArea\)/);
  assert.match(card, /View stay/);
  assert.doesNotMatch(card, /ReserveButton/);
  assert.match(detail, /stay-book-room/);
  assert.match(detail, /stay-directions/);
  assert.match(detail, /PANDA_RATING_BABY/);
});
