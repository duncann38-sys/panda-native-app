import { PANDA_DISCOVERY_API } from '@/constants/services';
import { classifyGooglePlace } from '@/data/venue-categories';
import type { Venue } from '@/data/venues';

export type VenueSearchLocation = {
  latitude: number;
  longitude: number;
} | null;

export type PandaMeVenueSearchPage = {
  venues: Venue[];
  nextPageToken?: string;
};

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function number(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
}

function priceLabel(value: unknown): string {
  const label = text(value);
  const poundCount = label.match(/£/g)?.length ?? 0;
  if (poundCount) return '£'.repeat(Math.min(poundCount, 4));
  if (/PRICE_LEVEL_FREE/i.test(label)) return 'Free';
  if (/PRICE_LEVEL_INEXPENSIVE/i.test(label)) return '£';
  if (/PRICE_LEVEL_MODERATE/i.test(label)) return '££';
  if (/PRICE_LEVEL_EXPENSIVE/i.test(label)) return '£££';
  if (/PRICE_LEVEL_VERY_EXPENSIVE/i.test(label)) return '££££';
  return '';
}

function distanceBetween(
  origin: Exclude<VenueSearchLocation, null>,
  destination: { latitude: number; longitude: number },
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = radians(destination.latitude - origin.latitude);
  const longitudeDelta = radians(destination.longitude - origin.longitude);
  const a =
    Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(origin.latitude))
      * Math.cos(radians(destination.latitude))
      * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeVenue(
  value: unknown,
  area: string,
  origin: VenueSearchLocation,
): Venue | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const id = text(raw.id);
  const name = text(raw.name);
  const latitude = number(raw.lat);
  const longitude = number(raw.lng);
  if (!id || !name || latitude === undefined || longitude === undefined) return null;

  const type = text(raw.type) || text(raw.primaryType) || 'Restaurant';
  const types = strings(raw.types);
  const sourceQueries = strings(raw.sourceQueries);
  const classification = classifyGooglePlace({
    name,
    type,
    primaryType: text(raw.primaryType) || undefined,
    types,
    sourceQueries,
    hasMusic: raw.hasMusic === true,
  });
  if (!['Restaurant', 'Bar', 'Coffee', 'Pub'].includes(classification.primary)) return null;

  const rawPhotoNames = Array.isArray(raw.photoNames) ? raw.photoNames : [];
  const photoNames = rawPhotoNames.flatMap((photo) => {
    if (!photo || typeof photo !== 'object' || Array.isArray(photo)) return [];
    const record = photo as Record<string, unknown>;
    const photoName = text(record.name);
    return /^places\/[^/]+\/photos\/[^/]+$/.test(photoName)
      ? [{ name: photoName, attribution: text(record.attribution) }]
      : [];
  }).slice(0, 10);
  const photoAttribution = text(raw.photoAttribution) || photoNames[0]?.attribution || '';
  const distanceMeters =
    origin
      ? distanceBetween(origin, { latitude, longitude })
      : number(raw.distanceMeters) ?? 0;
  const distance = distanceMeters > 0
    ? distanceMeters >= 1_000
      ? `${(distanceMeters / 1_000).toFixed(1)} km`
      : `${Math.max(1, Math.round(distanceMeters))} m`
    : 'Nearby';
  const walkingTime = distanceMeters > 0
    ? `≈ ${Math.max(1, Math.round(distanceMeters / 80))} min walk`
    : 'Directions available';
  const mapsUri =
    text(raw.directionsLink)
    || text(raw.mapsUri)
    || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}&query_place_id=${encodeURIComponent(id)}`;
  const rating = number(raw.rating);
  const ratingCount = number(raw.ratingCount) ?? 0;
  const openingHours = Array.isArray(raw.openingHours)
    ? raw.openingHours.map((item) => text(item))
    : undefined;
  const todayIndex = (new Date().getDay() + 6) % 7;
  const todayHoursValue = openingHours?.[todayIndex];
  const todayHours = typeof todayHoursValue === 'string'
    ? todayHoursValue.replace(/^[^:]+:\s*/, '')
    : undefined;
  const fullAddress = text(raw.fullAddress) || text(raw.address) || [name, area].filter(Boolean).join(', ');

  return {
    id,
    name,
    neighborhood: area || text(raw.neighborhood) || 'Nearby',
    category: classification.primary,
    type,
    distance,
    walkingTime,
    rating: rating === undefined ? '' : rating.toFixed(1),
    ratingCount,
    price: priceLabel(raw.price),
    distanceMeters,
    description: `${type}${area ? ` near ${area}` : ''}.`,
    hours: raw.cachedAt
      ? 'Saved place · hours may have changed'
      : todayHours || 'Live hours unavailable',
    openingHours,
    feature: type,
    fullAddress,
    latitude,
    longitude,
    source: 'google_places',
    sourceAttribution: ['Google Maps', photoAttribution].filter(Boolean).join(' · '),
    openNow: raw.openNow === true,
    cached: Boolean(raw.cachedAt),
    website: text(raw.website) || text(raw.menuLink) || mapsUri,
    mapsUri,
    phone: text(raw.phone),
    premium: false,
    banging: false,
    promoted: false,
    photoAttributions: photoAttribution ? [photoAttribution] : [],
    photoName: text(raw.photoName) || photoNames[0]?.name,
    photoCount: Math.max(number(raw.photoCount) ?? 0, photoNames.length),
    primaryPhotoPath: text(raw.primaryPhotoPath) || undefined,
    photoNames,
    detailsDeferred: raw.detailsDeferred === true,
    discoveryCategories: classification.categories,
  };
}

function queryWithArea(query: string, area: string): string {
  const cleanArea = area.trim();
  if (!cleanArea || query.toLowerCase().includes(cleanArea.toLowerCase())) return query;
  return `${query} in ${cleanArea}`;
}

export async function searchPandaMeVenues(input: {
  query: string;
  area: string;
  location: VenueSearchLocation;
  pageToken?: string;
  signal?: AbortSignal;
}): Promise<PandaMeVenueSearchPage> {
  const query = queryWithArea(input.query.trim(), input.area);
  const body: Record<string, unknown> = { venuesOnly: true, query };
  if (input.location) {
    body.location = { lat: input.location.latitude, lng: input.location.longitude };
  }
  if (input.pageToken) body.pageToken = input.pageToken;

  const response = await fetch(`${PANDA_DISCOVERY_API}/api/panda-ai`, {
    method: 'POST',
    signal: input.signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Live venue search failed (${response.status}).`);

  const payload: unknown = await response.json();
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Live venue search returned an invalid response.');
  }
  const result = payload as Record<string, unknown>;
  if (!Array.isArray(result.venues)) throw new Error('Live venue search returned no venue list.');
  const venues = result.venues.flatMap((item) => {
    const venue = normalizeVenue(item, input.area.trim(), input.location);
    return venue ? [venue] : [];
  });
  return {
    venues: [...new Map(venues.map((venue) => [venue.id, venue])).values()],
    nextPageToken: typeof result.nextPageToken === 'string' ? result.nextPageToken : undefined,
  };
}
