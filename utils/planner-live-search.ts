export type PlannerSearchCoordinates = { latitude: number; longitude: number };

export type PlannerSearchPage<T> = {
  venues?: T[];
  nextPageToken?: string;
  error?: string;
  areaUnavailable?: boolean;
};

export type PlannerSearchResults<T> = {
  venues: T[];
  areaUnavailable: boolean;
};

export const PLANNER_SEARCH_MAX_PAGES = 3;
export const PLANNER_SEARCH_TARGET_VENUES = 60;
export const PLANNER_SEARCH_QUERY_LIMIT = 3;

export function plannerSearchRequestBody(
  query: string,
  area: string,
  coordinates?: PlannerSearchCoordinates | null,
  pageToken?: string,
) {
  const normalizedArea = area.trim();
  return {
    venuesOnly: true,
    plannerSearch: true,
    query,
    openNow: false,
    ...(normalizedArea
      ? { area: normalizedArea }
      : coordinates
        ? { location: { lat: coordinates.latitude, lng: coordinates.longitude } }
        : {}),
    ...(pageToken ? { pageToken } : {}),
  };
}

/** Fetch a bounded set of live Place pages, keeping enough distinct venues for Planner shuffle. */
export async function fetchPlannerSearchPages<T extends { id: string }>(
  endpoint: string,
  baseBody: ReturnType<typeof plannerSearchRequestBody>,
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
  maxPages = PLANNER_SEARCH_MAX_PAGES,
): Promise<PlannerSearchResults<T>> {
  const venues: T[] = [];
  const seen = new Set<string>();
  let pageToken: string | undefined;

  const pageLimit = Math.max(1, Math.min(PLANNER_SEARCH_MAX_PAGES, Math.trunc(maxPages)));
  for (let pageIndex = 0; pageIndex < pageLimit; pageIndex += 1) {
    if (signal.aborted) throw new Error('Planner venue search was cancelled');
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      signal,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...baseBody, ...(pageToken ? { pageToken } : {}) }),
    });
    if (!response.ok) {
      if (venues.length) break;
      const payload = await response.json().catch(() => ({})) as PlannerSearchPage<T>;
      throw new Error(payload.error || 'Planner venue search failed');
    }
    const payload = await response.json() as PlannerSearchPage<T>;
    if (payload.areaUnavailable) return { venues: [], areaUnavailable: true };
    if (!Array.isArray(payload.venues)) {
      if (venues.length) break;
      throw new Error('Live venue search returned no venue list');
    }
    for (const venue of payload.venues) {
      if (!venue?.id || seen.has(venue.id)) continue;
      seen.add(venue.id);
      venues.push(venue);
    }
    if (!payload.nextPageToken || seen.size >= PLANNER_SEARCH_TARGET_VENUES) break;
    pageToken = payload.nextPageToken;
  }
  return { venues, areaUnavailable: false };
}

/** Search distinct Planner roles in parallel, then interleave their nearest results. */
export async function fetchPlannerSearchQueries<T extends { id: string }>(
  endpoint: string,
  requestBodies: ReturnType<typeof plannerSearchRequestBody>[],
  signal: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<PlannerSearchResults<T>> {
  const bodies = requestBodies.slice(0, PLANNER_SEARCH_QUERY_LIMIT);
  const resultGroups = await Promise.all(
    bodies.map((body) => fetchPlannerSearchPages<T>(endpoint, body, signal, fetchImpl, 1)),
  );
  if (signal.aborted) throw new Error('Planner venue search was cancelled');
  if (resultGroups.some((result) => result.areaUnavailable)) {
    return { venues: [], areaUnavailable: true };
  }

  const venues: T[] = [];
  const seen = new Set<string>();
  const maxGroupSize = Math.max(0, ...resultGroups.map((result) => result.venues.length));
  for (let index = 0; index < maxGroupSize && venues.length < PLANNER_SEARCH_TARGET_VENUES; index += 1) {
    for (const result of resultGroups) {
      const venue = result.venues[index];
      if (!venue?.id || seen.has(venue.id)) continue;
      seen.add(venue.id);
      venues.push(venue);
      if (venues.length >= PLANNER_SEARCH_TARGET_VENUES) break;
    }
  }
  return { venues, areaUnavailable: false };
}
