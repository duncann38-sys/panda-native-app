import assert from 'node:assert/strict';
import test from 'node:test';
import {
  collectStayPropertyPages,
  fetchLiveStayOffers,
  mapStayOffersToVenues,
  mergeStaySearchResults,
  stayCurrencyForCountry,
  stayPropertySearchQueries,
} from '../utils/stay-search.ts';
import { safeStayPhotoSources } from '../utils/venue-photo-data.ts';

const request = {
  checkin: '2026-12-21', checkout: '2026-12-23', adults: 2,
  latitude: 51.47, longitude: -0.12, radiusKm: 8,
  currency: 'GBP', countryCode: 'GB', sessionId: 'stay-session-123',
};
const offer = {
  propertyId: '12345', name: 'Riverside House', propertyType: 'Bed & breakfast',
  fullAddress: 'Nine Elms, London', city: 'London', latitude: 51.47, longitude: -0.12,
  guestRating: 4.8, ratingCount: 240, starRating: 5, distanceKm: 0.4,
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
  assert.equal(venue.hotelStarRating, 5);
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

test('a changed stay location cancels an in-flight rate request', async () => {
  const controller = new AbortController();
  const fetchImpl = async (_url, init) => new Promise((_, reject) => {
    if (init.signal.aborted) {
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
      return;
    }
    init.signal.addEventListener('abort', () => {
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    }, { once: true });
  });
  const pending = fetchLiveStayOffers('https://panda-ai-proxy.vercel.app', request, fetchImpl, controller.signal);
  controller.abort();
  await assert.rejects(pending, error => error.name === 'AbortError');
});

test('Stays keeps up to ten safe property photos for the in-app gallery', () => {
  const images = Array.from({ length: 12 }, (_, index) => 'https://images.trvl-media.com/hotel-' + index + '.jpg');
  const [venue] = mapStayOffersToVenues([{ ...offer, images }]);
  assert.equal(venue.photoUris?.length, 10);
  assert.equal(venue.photoUris?.[9]?.uri, images[9]);
});

test('hotel searches use the selected area and cover luxury and full-service properties', () => {
  assert.deepEqual(stayPropertySearchQueries('  Mayfair   London  '), [
    '5 star hotels near Mayfair London',
    'luxury hotels near Mayfair London',
    'full service hotels near Mayfair London',
    'large hotel chains near Mayfair London',
    'hotels near Mayfair London',
  ]);
});

test('stay directory pagination deduplicates results and stops at the requested cap', async () => {
  const calls = [];
  const result = await collectStayPropertyPages(
    ['luxury hotels near Mayfair', 'hotels near Mayfair'],
    async (query, pageToken) => {
      calls.push({ query, pageToken });
      const page = pageToken ? 2 : 1;
      return {
        venues: [
          { id: query + '-' + page },
          { id: 'shared-' + page },
        ],
        nextPageToken: page === 1 ? query + '-next' : undefined,
      };
    },
    { limit: 4, maxPagesPerQuery: 2 },
  );
  assert.equal(result.venues.length, 4);
  assert.equal(new Set(result.venues.map(venue => venue.id)).size, 4);
  assert.equal(result.pagesLoaded, 4);
  assert.equal(calls.filter(call => call.pageToken).length, 2);
});

test('Expedia rate data replaces duplicate properties without losing the best photos', () => {
  const [offerVenue] = mapStayOffersToVenues([offer]);
  const merged = mergeStaySearchResults([{
    id: 'google:123',
    name: 'Riverside House',
    source: 'google_places',
    photoNames: [{ name: 'places/google:123/photos/photo1', attribution: 'Google' }],
    photoCount: 1,
    photoAttributions: ['Google'],
    staySearchRelevance: 0,
    distanceMeters: 400,
  }], [offerVenue]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].source, 'expedia');
  assert.equal(merged[0].hotelStarRating, 5);
  assert.equal(merged[0].stayAvailability?.bookingUrl, offer.bookingUrl);
  assert.equal(merged[0].photoNames?.[0]?.attribution, 'Google');
  assert.equal(merged[0].photoUris?.length, 1);
  assert.deepEqual(safeStayPhotoSources(merged[0]).map(photo => photo.kind), ['uri', 'google']);
  assert.equal(merged[0].staySearchRelevance, 0);
});
