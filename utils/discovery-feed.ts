type SearchPageIdentity = {
  id?: unknown;
  name?: unknown;
  lat?: unknown;
  lng?: unknown;
};

export function hasUsableSearchPageIdentity(result: SearchPageIdentity): boolean {
  const id = typeof result.id === 'string' ? result.id.trim() : '';
  const name = typeof result.name === 'string' ? result.name.trim() : '';
  const latitude = typeof result.lat === 'number' || typeof result.lat === 'string' ? Number(result.lat) : Number.NaN;
  const longitude = typeof result.lng === 'number' || typeof result.lng === 'string' ? Number(result.lng) : Number.NaN;
  return Boolean(
    id
    && !id.startsWith('osm:')
    && name
    && Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && Math.abs(latitude) <= 90
    && Math.abs(longitude) <= 180,
  );
}

export function selectLivePageVenues<T extends { id: string }>(
  category: string,
  pageIds: Set<string> | undefined,
  venues: T[],
): T[] {
  if (pageIds) return venues.filter((venue) => pageIds.has(venue.id));
  return category === 'All' ? venues : [];
}
