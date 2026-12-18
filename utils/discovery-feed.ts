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

export function tagSearchResultForCategory<T extends { discoveryCategories?: C[] }, C extends string>(
  venue: T,
  category: C,
): T {
  return {
    ...venue,
    discoveryCategories: [...new Set([...(venue.discoveryCategories ?? []), category])],
  };
}

export function mergeLimitedSearchResults<T extends { id: string; distanceMeters?: number }>(
  existing: T[],
  incoming: T[],
  includedIds: Set<string>,
  limit: number,
): T[] {
  const merged = new Map(existing.map((venue) => [venue.id, venue]));
  const ordered = [...incoming].sort(
    (a, b) => (a.distanceMeters ?? Number.POSITIVE_INFINITY)
      - (b.distanceMeters ?? Number.POSITIVE_INFINITY),
  );

  for (const venue of ordered) {
    const current = merged.get(venue.id);
    if (current || includedIds.has(venue.id)) {
      includedIds.add(venue.id);
      merged.set(venue.id, current ? { ...current, ...venue } : venue);
      continue;
    }
    if (includedIds.size >= limit) continue;
    includedIds.add(venue.id);
    merged.set(venue.id, venue);
  }

  return [...merged.values()].sort(
    (a, b) => (a.distanceMeters ?? Number.POSITIVE_INFINITY)
      - (b.distanceMeters ?? Number.POSITIVE_INFINITY),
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
