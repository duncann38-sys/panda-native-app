import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchLiveStayOffers, mapStayOffersToVenues, stayCurrencyForCountry } from '../utils/stay-search.ts';

const request = {
  checkin: '2026-12-21', checkout: '2026-12-23', adults: 2,
  latitude: 51.47, longitude: -0.12, radiusKm: 8,
  currency: 'GBP', countryCode: 'GB', sessionId: 'stay-session-123',
};
const offer = {
  propertyId: '12345', name: 'Riverside House', propertyType: 'Bed & breakfast',
  fullAddress: 'Nine Elms, London', city: 'London', latitude: 51.47, longitude: -0.12,
  guestRating: 4.8, ratingCount: 240, distanceKm: 0.4,
  images: ['https://images.trvl-media.com/riverside.jpg', 'https://bad.example/image.jpg'],
  roomName: 'King room', totalAmount: '240.00', nightlyAmount: '120.00', currency: 'GBP',
  nights: 2, checkin: '2026-12-21', checkout: '2026-12-23', adults: 2,
  refundable: true, bookingUrl: 'https://www.expedia.co.uk/Hotel.h12345',
};

test('stay search uses the selected country currency with a GBP fallback', () => {
  assert.equal(stayCurrencyForCountry('US'), 'USD');
  assert.equal(stayCurrencyForCountry('gb'), 'GBP');
  assert.equal(stayCurrencyForCountry('XX'), 'GBP');
});

test('live Expedia offers map to Panda Stays with safe photos and complete price data', () => {
  const [venue] = mapStayOffersToVenues([offer]);
  assert.equal(venue.id, 'expedia:12345');
  assert.equal(venue.source, 'expedia');
  assert.equal(venue.category, 'Stay');
  assert.equal(venue.rating, '4.8');
  assert.equal(venue.ratingCount, 240);
  assert.equal(venue.photoUris?.length, 1);
  assert.equal(venue.stayAvailability?.totalAmount, '240.00');
  assert.equal(venue.stayAvailability?.bookingUrl, offer.bookingUrl);
});

test('Panda requests live rates from its server without exposing provider credentials', async () => {
  let calledUrl = '';
  let sentBody = '';
  const fetchImpl = async (url, init) => {
    calledUrl = String(url);
    sentBody = String(init?.body || '');
    return { ok: true, json: async () => ({ ok: true, offers: [offer] }) };
  };
  const offers = await fetchLiveStayOffers('https://panda-ai-proxy.vercel.app/', request, fetchImpl);
  assert.equal(calledUrl, 'https://panda-ai-proxy.vercel.app/api/stays/search');
  assert.deepEqual(JSON.parse(sentBody), request);
  assert.equal(offers[0].propertyId, '12345');
  assert.equal(sentBody.includes('sharedSecret'), false);
});

test('missing partner configuration surfaces a stable error code', async () => {
  const fetchImpl = async () => ({ ok: false, json: async () => ({ error: 'expedia_not_configured' }) });
  await assert.rejects(fetchLiveStayOffers('https://panda-ai-proxy.vercel.app', request, fetchImpl), error => error.code === 'expedia_not_configured');
});

test('Stays keeps up to ten safe property photos for the in-app gallery', () => {
  const images = Array.from({ length: 12 }, (_, index) => 'https://images.trvl-media.com/hotel-' + index + '.jpg');
  const [venue] = mapStayOffersToVenues([{ ...offer, images }]);
  assert.equal(venue.photoUris?.length, 10);
  assert.equal(venue.photoUris?.[9]?.uri, images[9]);
});
