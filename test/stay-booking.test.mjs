import assert from 'node:assert/strict';
import test from 'node:test';
import { airbnbSearchUrl, expediaSearchUrl, stayBookingDestination } from '../utils/stay-booking.ts';

const dates = { checkin: '2026-12-22', checkout: '2026-12-24', adults: 3 };

test('Expedia search keeps the selected destination, dates, and guests', () => {
  const url = new URL(expediaSearchUrl('New York', dates));
  assert.equal(url.hostname, 'www.expedia.co.uk');
  assert.equal(url.searchParams.get('destination'), 'New York');
  assert.equal(url.searchParams.get('startDate'), dates.checkin);
  assert.equal(url.searchParams.get('endDate'), dates.checkout);
  assert.equal(url.searchParams.get('adults'), '3');
});

test('Airbnb in-app search carries the selected location, dates, and guests', () => {
  const url = new URL(airbnbSearchUrl('Chelsea, London', dates));
  assert.equal(url.hostname, 'www.airbnb.com');
  assert.equal(url.searchParams.get('checkin'), dates.checkin);
  assert.equal(url.searchParams.get('checkout'), dates.checkout);
  assert.equal(url.searchParams.get('adults'), '3');
});

test('Expedia offer uses its verified property booking URL', () => {
  const venue = { id: 'expedia:12345', name: 'Hotel', fullAddress: 'London', neighborhood: 'London', website: '', mapsUri: '', stayAvailability: { bookingUrl: 'https://www.expedia.co.uk/Hotel.h12345' } };
  assert.deepEqual(stayBookingDestination(venue), { url: 'https://www.expedia.co.uk/Hotel.h12345', source: 'expedia_rate' });
});
