import type { PlannerSearchResult } from '@/components/PandaPlannerSheet';
import { PANDA_RUNTIME_API } from '@/constants/services';
import { withoutCachedGooglePhotoReferences } from '@/utils/venue-photo-data';

type Coordinates = { latitude: number; longitude: number };
export type BangingResult = PlannerSearchResult & {
  luxurySource?: string;
  neighborhood?: string;
  bangingTransitMinutes?: number;
  bangingVerifiedAt?: number;
};
export type BangingArea = {
  results: BangingResult[];
  premiumJourneys: Record<string, { bangingTransitMinutes: number; bangingVerifiedAt: number }>;
  complete: boolean;
};

const cache = new Map<string, { expires: number; results: BangingArea }>();
const flights = new Map<string, Promise<BangingArea>>();
const failures = new Map<string, { expires: number; error: Error }>();

async function fetchWithDeadline(input: string, milliseconds = 5_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), milliseconds);
  try {
    return await fetch(input, { signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

export function getBangingAreaResults(origin: Coordinates, premiumIds: string[] = []): Promise<BangingArea> {
  const latitude = Number(origin.latitude.toFixed(4));
  const longitude = Number(origin.longitude.toFixed(4));
  const ids = [...new Set(premiumIds)].sort().slice(0, 10);
  const key = `${latitude}:${longitude}:${ids.join(',')}`;
  const stored = cache.get(key);
  if (stored && stored.expires > Date.now()) return Promise.resolve(stored.results);
  const failed = failures.get(key);
  if (failed && failed.expires > Date.now()) return Promise.reject(failed.error);
  if (failed) failures.delete(key);
  const existing = flights.get(key);
  if (existing) return existing;
  for (const [oldKey, value] of cache) if (value.expires <= Date.now()) cache.delete(oldKey);
  const params = new URLSearchParams({
    banging: '1',
    premium_ids: ids.join(','),
    latitude: String(latitude),
    longitude: String(longitude),
  });
  const promise = fetchWithDeadline(`${PANDA_RUNTIME_API}/api/partner/venues?${params}`)
    .then(async response => {
      if (!response.ok) throw new Error(`Banging area lookup unavailable (${response.status})`);
      const body = await response.json() as BangingArea & { expiresAt: number };
      if (!Array.isArray(body.results) || !body.premiumJourneys || !Number.isFinite(body.expiresAt)) {
        throw new Error('Banging returned incomplete travel verification');
      }
      const liveArea: BangingArea = {
        results: body.results,
        premiumJourneys: body.premiumJourneys,
        complete: body.complete,
      };
      cache.set(key, {
        results: { ...liveArea, results: liveArea.results.map(withoutCachedGooglePhotoReferences) },
        expires: Math.min(body.expiresAt, Date.now() + 3 * 60 * 60 * 1000),
      });
      failures.delete(key);
      return liveArea;
    })
    .catch(error => {
      failures.set(key, { expires: Date.now() + 60_000, error });
      throw error;
    })
    .finally(() => flights.delete(key));
  flights.set(key, promise);
  return promise;
}
