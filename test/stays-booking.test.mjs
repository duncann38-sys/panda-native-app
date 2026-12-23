import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { airbnbSearchUrl, expediaSearchUrl, normalizeExpediaBookingUrl, normalizeStayWebUrl, stayBookingDestination } from '../utils/stay-booking.ts';

const baseStay = {
  id: 'hotel-1',
  name: 'The Example Hotel',
  fullAddress: '12 River Road, London SW8',
  neighborhood: 'Nine Elms',
  mapsUri: 'https://www.google.com/maps/place/example',
  website: 'https://examplehotel.co.uk/rooms',
};

test('stay booking prefers a normalized property booking link before a general Expedia search', () => {
  const destination = stayBookingDestination(baseStay);
  assert.equal(destination.source, 'property_website');
  assert.equal(destination.url, baseStay.website);
  const fallback = stayBookingDestination({ ...baseStay, website: '' });
  const url = new URL(fallback.url);
  assert.equal(fallback.source, 'expedia_search');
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

test('stay booking links accept scheme-less sites, upgrade HTTP, and reject non-Expedia offer hosts', () => {
  assert.equal(normalizeStayWebUrl('hotel.example/booking'), 'https://hotel.example/booking');
  assert.equal(normalizeStayWebUrl('http://hotel.example/booking'), 'https://hotel.example/booking');
  assert.equal(normalizeStayWebUrl('mailto:book@hotel.example'), null);
  assert.equal(normalizeStayWebUrl('https://maps.google.com/?q=hotel'), null);
  assert.equal(normalizeExpediaBookingUrl('http://www.expedia.co.uk/Hotel.h1'), 'https://www.expedia.co.uk/Hotel.h1');
  assert.equal(normalizeExpediaBookingUrl('https://booking.example/hotel'), null);
});

test('Airbnb action opens an area search rather than inventing Panda listings', () => {
  const url = new URL(airbnbSearchUrl('Battersea, London'));
  assert.equal(url.origin, 'https://www.airbnb.com');
  assert.equal(url.pathname, '/s/Battersea%2C%20London/homes');
  assert.equal(url.searchParams.get('adults'), '2');
});

test('Stays has its own room-first result and booking details screen', () => {
  const screen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../components/StaySuggestionRow.tsx', import.meta.url), 'utf8');
  const detail = readFileSync(new URL('../app/stay/[id].tsx', import.meta.url), 'utf8');
  assert.match(screen, /label: 'Stays'.*bed-outline/s);
  assert.match(screen, /<StaySuggestionRow/);
  assert.match(screen, /airbnbSearchUrl\(stayProviderArea/);
  assert.match(screen, /stayBookingDestination\(item, staySearchInput\)/);
  assert.match(screen, /expediaFallbackUrl: expediaSearchUrl/);
  assert.match(screen, /<StaySearchPanel/);
  assert.match(card, /Book direct|Find booking/);
  assert.match(card, /onShare/);
  assert.doesNotMatch(card, /ReserveButton/);
  assert.match(detail, /stay-book-room/);
  assert.match(detail, /stay-directions/);
  assert.match(detail, /stayBookingDestination\(venue\)/);
  assert.match(detail, /\/stay\/search/);
  assert.match(detail, /PANDA_RATING_BABY/);
  assert.match(detail, /hasRating && venue.source !== 'expedia'/);
  const reservation = readFileSync(new URL('../components/VenueReservationScreen.tsx', import.meta.url), 'utf8');
  assert.match(reservation, /reservation-stay-search-fallback/);
  assert.match(reservation, /normalizeExpediaBookingUrl\(fallbackParam\)/);
  assert.match(reservation, /\{!isStayMode \? \([\s\S]*?reservation-open-browser/);
});
