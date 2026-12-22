import type { Venue } from '@/data/venues';
import type { StaySearchInput } from '@/components/StaySearchPanel';

export type StayApiOffer = {
  propertyId: string;
  name: string;
  propertyType: string;
  fullAddress: string;
  city: string;
  latitude?: number;
  longitude?: number;
  guestRating?: number;
  ratingCount: number;
  starRating?: number;
  distanceKm?: number;
  images: string[];
  roomName: string;
  totalAmount: string;
  nightlyAmount: string;
  currency: string;
  nights: number;
  checkin: string;
  checkout: string;
  adults: number;
  refundable?: boolean;
  bookingUrl: string;
};

export type StayDirectoryPage<T> = {
  venues: T[];
  nextPageToken?: string;
  failure?: unknown;
};

export function stayPropertySearchQueries(area: string) {
  const location = area.trim().replace(/\s+/g, ' ');
  const suffix = location ? ` near ${location}` : '';
  return [
    `5 star hotels${suffix}`,
    `luxury hotels${suffix}`,
    `full service hotels${suffix}`,
    `large hotel chains${suffix}`,
    `hotels${suffix}`,
  ];
}

export async function collectStayPropertyPages<T extends { id: string }>(
  queries: readonly string[],
  fetchPage: (query: string, pageToken?: string) => Promise<StayDirectoryPage<T>>,
  options: {
    limit?: number;
    maxPagesPerQuery?: number;
    onPage?: (venues: T[]) => void;
  } = {},
): Promise<{ venues: T[]; failures: unknown[]; pagesLoaded: number }> {
  const limit = Number.isFinite(options.limit) ? Math.max(1, Math.floor(options.limit!)) : 100;
  const maxPagesPerQuery = Number.isFinite(options.maxPagesPerQuery)
    ? Math.max(1, Math.floor(options.maxPagesPerQuery!))
    : 3;
  const uniqueQueries = [...new Set(queries.map(query => query.trim()).filter(Boolean))].slice(0, 5);
  const venuesById = new Map<string, T>();
  const failures: unknown[] = [];
  let pagesLoaded = 0;

  const firstPages = await Promise.all(uniqueQueries.map(async query => {
    try {
      return { query, page: await fetchPage(query) };
    } catch (error) {
      return { query, page: { venues: [], failure: error } as StayDirectoryPage<T> };
    }
  }));

  const pending: Array<{ query: string; pageToken: string; pages: number }> = [];
  const appendPage = (page: StayDirectoryPage<T>) => {
    if (page.failure) failures.push(page.failure);
    for (const venue of page.venues) {
      const id = typeof venue?.id === 'string' ? venue.id.trim() : '';
      if (id && !venuesById.has(id)) venuesById.set(id, venue);
    }
  };

  for (const { query, page } of firstPages) {
    pagesLoaded += 1;
    appendPage(page);
    if (page.nextPageToken) pending.push({ query, pageToken: page.nextPageToken, pages: 1 });
  }
  options.onPage?.([...venuesById.values()].slice(0, limit));

  while (pending.length && venuesById.size < limit) {
    const batch = pending.splice(0, 3);
    const nextPages = await Promise.all(batch.map(async request => {
      try {
        return { request, page: await fetchPage(request.query, request.pageToken) };
      } catch (error) {
        return { request, page: { venues: [], failure: error } as StayDirectoryPage<T> };
      }
    }));

    for (const { request, page } of nextPages) {
      pagesLoaded += 1;
      appendPage(page);
      if (page.nextPageToken && request.pages < maxPagesPerQuery) {
        pending.push({ query: request.query, pageToken: page.nextPageToken, pages: request.pages + 1 });
      }
    }
    options.onPage?.([...venuesById.values()].slice(0, limit));
  }

  return {
    venues: [...venuesById.values()].slice(0, limit),
    failures,
    pagesLoaded,
  };
}

function stayNameKey(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function mergeStaySearchResults(directory: Venue[], offers: Venue[]): Venue[] {
  const results = [...directory];
  const indexByName = new Map<string, number>();
  const ids = new Set<string>();
  results.forEach((venue, index) => {
    ids.add(venue.id);
    const key = stayNameKey(venue.name);
    if (key && !indexByName.has(key)) indexByName.set(key, index);
  });

  for (const offer of offers) {
    const key = stayNameKey(offer.name);
    const existingIndex = key ? indexByName.get(key) : undefined;
    if (existingIndex !== undefined) {
      const existing = results[existingIndex];
      const existingPhotoCount = Math.max(
        existing.photoNames?.length ?? 0,
        existing.photoUris?.length ?? 0,
        existing.photoCount ?? 0,
      );
      const offerPhotoCount = Math.max(offer.photoUris?.length ?? 0, offer.photoCount ?? 0);
      const useOfferPhotos = offerPhotoCount > existingPhotoCount;
      results[existingIndex] = {
        ...existing,
        ...offer,
        hotelStarRating: offer.hotelStarRating ?? existing.hotelStarRating,
        photoName: useOfferPhotos ? undefined : existing.photoName ?? offer.photoName,
        photoNames: useOfferPhotos ? undefined : existing.photoNames ?? offer.photoNames,
        photoUris: useOfferPhotos ? offer.photoUris : existing.photoUris ?? offer.photoUris,
        photoAttributions: useOfferPhotos
          ? offer.photoAttributions
          : existing.photoAttributions.length ? existing.photoAttributions : offer.photoAttributions,
        photoCount: Math.max(existingPhotoCount, offerPhotoCount),
        staySearchRelevance: existing.staySearchRelevance,
        distanceMeters: Number.isFinite(offer.distanceMeters) && offer.distanceMeters < Number.MAX_SAFE_INTEGER
          ? offer.distanceMeters
          : existing.distanceMeters,
      };
      ids.add(offer.id);
      continue;
    }
    if (ids.has(offer.id)) continue;
    ids.add(offer.id);
    if (key) indexByName.set(key, results.length);
    results.push(offer);
  }

  return results.slice(0, 100);
}

const STAY_CURRENCY_BY_COUNTRY: Record<string, string> = {
  GB: 'GBP', US: 'USD', CA: 'CAD', AU: 'AUD', NZ: 'NZD', IE: 'EUR',
  FR: 'EUR', DE: 'EUR', ES: 'EUR', IT: 'EUR', PT: 'EUR', NL: 'EUR',
  BE: 'EUR', AT: 'EUR', FI: 'EUR', GR: 'EUR', CH: 'CHF', JP: 'JPY', SG: 'SGD',
};

export function stayCurrencyForCountry(countryCode?: string) {
  const normalized = countryCode?.trim().toUpperCase();
  return normalized ? STAY_CURRENCY_BY_COUNTRY[normalized] ?? 'GBP' : 'GBP';
}

export type StaySearchRequest = StaySearchInput & {
  latitude: number;
  longitude: number;
  radiusKm: number;
  currency: string;
  countryCode: string;
  sessionId: string;
};

export async function fetchLiveStayOffers(
  apiBase: string,
  request: StaySearchRequest,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<StayApiOffer[]> {
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetchImpl(apiBase.replace(/\/+$/, '') + '/api/stays/search', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
    let payload: { error?: string; offers?: StayApiOffer[] } = {};
    try { payload = await response.json() as { error?: string; offers?: StayApiOffer[] }; } catch { payload = {}; }
    if (!response.ok) {
      const error = new Error(payload.error || 'expedia_unavailable') as Error & { code?: string };
      error.code = payload.error || 'expedia_unavailable';
      throw error;
    }
    return Array.isArray(payload.offers) ? payload.offers : [];
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

function distanceText(value?: number) {
  if (!Number.isFinite(value) || Number(value) < 0) return '';
  const metres = Number(value) * 1000;
  return metres < 1000 ? Math.round(metres) + ' m away' : (metres / 1000).toFixed(1) + ' km away';
}

function safeImage(value: string) {
  try {
    const uri = new URL(value);
    if (uri.protocol !== 'https:' || !uri.hostname.toLowerCase().endsWith('trvl-media.com')) return '';
    return uri.toString();
  } catch {
    return '';
  }
}

export function mapStayOffersToVenues(offers: StayApiOffer[]): Venue[] {
  const result: Venue[] = [];
  for (const offer of offers) {
    const propertyId = String(offer.propertyId || '').trim();
    const name = String(offer.name || '').trim();
    const total = Number(offer.totalAmount);
    const nightly = Number(offer.nightlyAmount);
    if (!/^\d{1,16}$/.test(propertyId) || !name || !Number.isFinite(total) || total <= 0 || !Number.isFinite(nightly) || nightly <= 0) continue;
    const images = Array.isArray(offer.images) ? offer.images.map(safeImage).filter(Boolean).slice(0, 10) : [];
    const address = String(offer.fullAddress || offer.city || '').trim();
    const latitude = Number(offer.latitude);
    const longitude = Number(offer.longitude);
    const hasLocation = Number.isFinite(latitude) && latitude >= -90 && latitude <= 90
      && Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
    const ratingValue = Number(offer.guestRating);
    const rating = Number.isFinite(ratingValue) && ratingValue >= 1 && ratingValue <= 5 ? ratingValue.toFixed(1) : '';
    const count = Number(offer.ratingCount);
    const distance = Number(offer.distanceKm);
    const mapsQuery = [name, address].filter(Boolean).join(', ');
    result.push({
      id: 'expedia:' + propertyId,
      name,
      neighborhood: String(offer.city || 'Nearby').trim(),
      category: 'Stay',
      type: String(offer.propertyType || 'Stay').trim(),
      distance: distanceText(distance),
      walkingTime: '',
      rating,
      ratingCount: Number.isFinite(count) && count > 0 ? Math.floor(count) : 0,
      hotelStarRating: Number.isFinite(Number(offer.starRating))
        && Number(offer.starRating) >= 1
        && Number(offer.starRating) <= 5
        ? Number(offer.starRating)
        : undefined,
      price: '',
      distanceMeters: Number.isFinite(distance) && distance >= 0 ? distance * 1000 : Number.MAX_SAFE_INTEGER,
      description: 'Live room availability for your selected dates.',
      hours: '',
      feature: String(offer.roomName || 'Rooms available for your dates').trim(),
      fullAddress: address,
      ...(hasLocation ? { latitude, longitude } : {}),
      source: 'expedia',
      sourceAttribution: 'Expedia Group',
      openNow: false,
      website: '',
      mapsUri: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(mapsQuery),
      phone: '',
      premium: false,
      banging: false,
      promoted: false,
      photoAttributions: images.map(() => 'Expedia Group'),
      photoCount: images.length,
      photoUris: images.map(uri => ({ uri, attribution: 'Expedia Group' })),
      discoveryCategories: ['Stays'],
      stayAvailability: {
        provider: 'expedia',
        totalAmount: total.toFixed(2),
        nightlyAmount: nightly.toFixed(2),
        currency: String(offer.currency || 'GBP').toUpperCase(),
        nights: Number(offer.nights) || 1,
        checkin: String(offer.checkin || ''),
        checkout: String(offer.checkout || ''),
        adults: Number(offer.adults) || 1,
        roomName: String(offer.roomName || ''),
        refundable: offer.refundable,
        bookingUrl: String(offer.bookingUrl || ''),
      },
    });
  }
  return result;
}
