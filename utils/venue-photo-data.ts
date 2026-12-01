import type { Venue } from '@/data/venues';

export type SafeVenuePhotoData = {
  photoAttributions: string[];
  photoNames: NonNullable<Venue['photoNames']>;
  photoUris: NonNullable<Venue['photoUris']>;
  photoCount: number;
  photoName?: string;
  primaryPhotoPath?: string;
};

const MAX_VENUE_PHOTOS = 10;

export function safeVenuePhotoData(venue: Partial<Venue>): SafeVenuePhotoData {
  const photoAttributions = Array.isArray(venue.photoAttributions)
    ? venue.photoAttributions.filter((value): value is string => typeof value === 'string')
    : [];
  const photoNames = Array.isArray(venue.photoNames)
    ? venue.photoNames.filter((photo): photo is NonNullable<Venue['photoNames']>[number] => (
        Boolean(photo)
        && typeof photo === 'object'
        && typeof photo.name === 'string'
        && typeof photo.attribution === 'string'
      ))
    : [];
  const photoUris = Array.isArray(venue.photoUris)
    ? venue.photoUris.filter((photo): photo is NonNullable<Venue['photoUris']>[number] => (
        Boolean(photo)
        && typeof photo === 'object'
        && typeof photo.uri === 'string'
        && photo.uri.length > 0
      )).map(photo => ({
        uri: photo.uri,
        attribution: typeof photo.attribution === 'string' ? photo.attribution : '',
      }))
    : [];

  return {
    photoAttributions,
    photoNames,
    photoUris,
    photoCount: Number.isFinite(venue.photoCount)
      ? Math.max(0, Math.floor(venue.photoCount!))
      : 0,
    photoName: typeof venue.photoName === 'string' ? venue.photoName : undefined,
    primaryPhotoPath: typeof venue.primaryPhotoPath === 'string' ? venue.primaryPhotoPath : undefined,
  };
}

export function safeVenuePhotoLimit(data: SafeVenuePhotoData): number {
  const knownPhotoCount = Math.max(
    data.photoCount,
    data.photoNames.length,
    data.photoUris.length,
    data.photoAttributions.length,
    data.photoName ? 1 : 0,
    data.primaryPhotoPath ? 1 : 0,
  );
  return Math.min(MAX_VENUE_PHOTOS, knownPhotoCount);
}

const CACHED_GOOGLE_PHOTO_FIELDS = [
  'photoName',
  'photoNames',
  'photoUris',
  'photoAttributions',
  'photoAttribution',
  'photoCount',
  'primaryPhotoPath',
] as const;

/** Google photo references are short-lived; keep them only in the live response. */
export function withoutCachedGooglePhotoReferences<T extends object>(value: T): T {
  const safe = { ...value } as Record<string, unknown>;
  for (const field of CACHED_GOOGLE_PHOTO_FIELDS) delete safe[field];
  return safe as T;
}

export function canRequestVenuePhotoByPlaceId(venue: Pick<Partial<Venue>, 'id' | 'source'>): boolean {
  const id = venue.id;
  return venue.source !== 'openstreetmap'
    && typeof id === 'string'
    && !id.startsWith('osm:')
    && /^[A-Za-z0-9_-]{8,256}$/.test(id);
}

/** Keep a single on-demand image request available when Places photo metadata is absent. */
export function safeVenuePhotoRequestLimit(venue: Partial<Venue>): number {
  const knownPhotoCount = safeVenuePhotoLimit(safeVenuePhotoData(venue));
  return knownPhotoCount || (canRequestVenuePhotoByPlaceId(venue) ? 1 : 0);
}
