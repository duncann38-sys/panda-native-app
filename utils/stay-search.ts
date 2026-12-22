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

export async function fetchLiveStayOffers(apiBase: string, request: StaySearchRequest, fetchImpl: typeof fetch = fetch): Promise<StayApiOffer[]> {
  const controller = new AbortController();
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
