import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { airbnbSearchUrl, expediaSearchUrl, stayBookingDestination } from '../utils/stay-booking.ts';

const baseStay = {
  id: 'hotel-1',
  name: 'The Example Hotel',
  fullAddress: '12 River Road, London SW8',
  neighborhood: 'Nine Elms',
  mapsUri: 'https://www.google.com/maps/place/example',
  website: 'https://examplehotel.co.uk/rooms',
};

test('stay booking keeps room search inside Expedia instead of opening property websites', () => {
  const destination = stayBookingDestination(baseStay);
  const url = new URL(destination.url);
  assert.equal(destination.source, 'expedia_search');
  assert.equal(url.hostname, 'www.expedia.co.uk');
  assert.equal(url.searchParams.get('destination'), 'The Example Hotel, 12 River Road, London SW8');
});

test('live Expedia booking link takes priority and fallback search includes the selected dates', () => {
  const live = stayBookingDestination({ ...baseStay, stayAvailability: { provider: 'expedia', bookingUrl: 'https://www.expedia.co.uk/Hotel.h1', checkin: '2026-12-21', checkout: '2026-12-23', adults: 2 } });
  assert.deepEqual(live, { url: 'https://www.expedia.co.uk/Hotel.h1', source: 'expedia_rate' });
  const fallback = new URL(expediaSearchUrl('Nine Elms, London', { checkin: '2026-12-21', checkout: '2026-12-23', adults: 3 }));
  assert.equal(fallback.searchParams.get('startDate'), '2026-12-21');
  assert.equal(fallback.searchParams.get('endDate'), '2026-12-23');
  assert.equal(fallback.searchParams.get('adults'), '3');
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
  assert.match(screen, /<StaySearchPanel/);
  assert.match(card, /View stay/);
  assert.match(card, /onShare/);
  assert.doesNotMatch(card, /ReserveButton/);
  assert.match(detail, /stay-book-room/);
  assert.match(detail, /stay-directions/);
  assert.match(detail, /Continue to Expedia|Check Expedia availability/);
  assert.match(detail, /PANDA_RATING_BABY/);
  assert.match(detail, /hasRating && venue.source !== 'expedia'/);
});
