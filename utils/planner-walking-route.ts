import type { Venue } from '@/data/venues';
import { decodeRoutePolyline } from './route-geometry';

export const PLANNER_MAX_WALK_MINUTES = 40;

export function plannerWalkWithinLimit(durationMinutes: number, limit = PLANNER_MAX_WALK_MINUTES) {
  return Number.isFinite(durationMinutes) && durationMinutes >= 0 && durationMinutes <= limit;
}

export type PlannerWalkingLeg = {
  encoded: string;
  mode: 'walking';
  durationMinutes: number;
  distanceMeters: number;
  overLimit: boolean;
};

export async function loadPlannerOriginWalkingRoute(
  destination: Venue,
  origin: { latitude: number; longitude: number },
  apiBase: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<{ durationMinutes: number; distanceMeters: number }> {
  if (
    !/^ChI[\w-]+$/.test(destination.id)
    || !Number.isFinite(destination.latitude) || !Number.isFinite(destination.longitude)
    || !Number.isFinite(origin.latitude) || !Number.isFinite(origin.longitude)
    || Math.abs(origin.latitude) > 90 || Math.abs(origin.longitude) > 180
  ) throw new Error('Valid phone and Google venue coordinates are required for walking verification');

  const response = await request(
    `${apiBase}/api/partner/venues/${encodeURIComponent(destination.id)}/walking`
    + `?latitude=${encodeURIComponent(origin.latitude)}&longitude=${encodeURIComponent(origin.longitude)}`,
    { signal },
  );
  if (!response.ok) throw new Error('Walking time could not be verified');
  const data = await response.json() as Record<string, unknown>;
  if (
    typeof data.durationMinutes !== 'number' || !Number.isFinite(data.durationMinutes) || data.durationMinutes < 0
    || typeof data.distanceMeters !== 'number' || !Number.isFinite(data.distanceMeters) || data.distanceMeters < 0
  ) throw new Error('A verified walking time was not returned');
  return { durationMinutes: data.durationMinutes, distanceMeters: data.distanceMeters };
}

export async function loadPlannerWalkingRoute(
  stops: Venue[],
  apiBase: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<PlannerWalkingLeg[]> {
  if (stops.length < 2 || stops.length > 3 || stops.some((stop) =>
    !/^ChI[\w-]+$/.test(stop.id)
    || !Number.isFinite(stop.latitude) || !Number.isFinite(stop.longitude)
    || Math.abs(stop.latitude!) > 90 || Math.abs(stop.longitude!) > 180,
  )) throw new Error('Valid Google venue coordinates are required for the route');

  return Promise.all(stops.slice(1).map(async (destination, index) => {
    const origin = stops[index];
    const response = await request(
      `${apiBase}/api/partner/venues/${encodeURIComponent(destination.id)}/walking`
      + `?latitude=${encodeURIComponent(origin.latitude!)}&longitude=${encodeURIComponent(origin.longitude!)}`,
      { signal },
    );
    if (!response.ok) throw new Error('Walking paths are unavailable');
    const data = await response.json() as Record<string, unknown>;
    if (!data || typeof data.polyline !== 'string' || decodeRoutePolyline(data.polyline).length < 2
      || typeof data.durationMinutes !== 'number' || !Number.isFinite(data.durationMinutes) || data.durationMinutes < 0
      || typeof data.distanceMeters !== 'number' || !Number.isFinite(data.distanceMeters) || data.distanceMeters < 0) {
      throw new Error('A verified walking path was not returned');
    }
    return {
      encoded: data.polyline,
      mode: 'walking' as const,
      durationMinutes: data.durationMinutes,
      distanceMeters: data.distanceMeters,
      overLimit: !plannerWalkWithinLimit(data.durationMinutes),
    };
  }));
}
