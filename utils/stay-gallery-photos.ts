export type StayGalleryPhoto = {
  uri: string;
  attribution: string;
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function photoCredit(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    const names = value.flatMap(candidate => {
      const displayName = record(candidate)?.displayName;
      return typeof displayName === 'string' && displayName.trim() ? [displayName.trim()] : [];
    });
    if (names.length) return names.join(', ');
  }
  return fallback;
}

export function normalizeStayGalleryPhotos(
  payload: unknown,
  apiBase: string,
  venueId: string,
  venueName: string,
): StayGalleryPhoto[] {
  const photos = record(payload)?.photos;
  if (!Array.isArray(photos) || !apiBase.trim() || !venueId.trim()) return [];

  const normalizedBase = apiBase.replace(/\/+$/, '');
  const partnerPhotoPrefix = `/api/partner/venues/${encodeURIComponent(venueId)}/photos/`;
  const uniquePhotos = new Map<string, StayGalleryPhoto>();
  for (const candidate of photos) {
    const photo = record(candidate);
    const path = typeof photo?.path === 'string' ? photo.path.trim() : '';
    const allowedPath = path.startsWith(partnerPhotoPrefix) || path.startsWith('/api/place-photo?');
    if (!allowedPath || path.includes('..') || path.includes('\\')) continue;
    const uri = normalizedBase + path;
    if (uniquePhotos.has(uri)) continue;
    uniquePhotos.set(uri, { uri, attribution: photoCredit(photo?.attribution, venueName) });
    if (uniquePhotos.size >= 10) break;
  }
  return [...uniquePhotos.values()];
}
