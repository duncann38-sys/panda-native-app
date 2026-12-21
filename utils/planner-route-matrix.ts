import type { Venue } from '@/data/venues';
import { plannerDistanceMeters, plannerShuffleCandidate } from './planner-rules';

export const PLANNER_LEG_MAX_WALK_MINUTES = 25;
/** @deprecated Walking limits apply per leg; this alias remains for older Planner callers. */
export const PLANNER_TOTAL_WALK_MAX_MINUTES = PLANNER_LEG_MAX_WALK_MINUTES;
export const PLANNER_WALKING_RADIUS_METERS = 2_000;
export const PLANNER_LEG_MAX_TRANSIT_MINUTES = 25;
export const PLANNER_LEG_MAX_UBER_MINUTES = 35;
export const PLANNER_ROUTE_MATRIX_LIMIT = 20;

export type PlannerRouteMode = 'walking' | 'transit' | 'driving';
export type PlannerRouteOrigin = string | { latitude: number; longitude: number };
export type PlannerLegOptions = {
  walking: number | null;
  transit: number | null;
  driving: number | null;
};
export type PlannerLegChoice = {
  mode: PlannerRouteMode | null;
  durationMinutes: number | null;
  pending: boolean;
};
export type PlannerRouteMeasurements = {
  walking?: Record<string, number | null>;
  transit?: Record<string, number | null>;
  driving?: Record<string, number | null>;
};
export type PlannerLegSelection = {
  venue: Venue | null;
  mode: PlannerRouteMode | null;
  durationMinutes: number | null;
  confirmed: boolean;
};

/** Straight-line estimate only; never use it as a Google-verified route. */
export function estimatePlannerWalkingMinutes(
  origin: PlannerRouteOrigin,
  destination: Pick<Venue, 'latitude' | 'longitude'>,
) {
  if (typeof origin === 'string') return null;
  const distanceMeters = plannerDistanceMeters(origin, destination);
  if (!Number.isFinite(distanceMeters)) return null;
  return Math.max(1, Math.ceil(distanceMeters / 80));
}

/** Distance-based transit estimate when live Google transit duration is unavailable. */
export function estimatePlannerTransitMinutes(
  origin: PlannerRouteOrigin,
  destination: Pick<Venue, 'latitude' | 'longitude'>,
) {
  if (typeof origin === 'string') return null;
  const distanceMeters = plannerDistanceMeters(origin, destination);
  if (!Number.isFinite(distanceMeters)) return null;
  return Math.max(5, Math.ceil(distanceMeters / 260) + 4);
}

/** Distance-based drive/Uber estimate when live Google drive duration is unavailable. */
export function estimatePlannerDriveMinutes(
  origin: PlannerRouteOrigin,
  destination: Pick<Venue, 'latitude' | 'longitude'>,
) {
  if (typeof origin === 'string') return null;
  const distanceMeters = plannerDistanceMeters(origin, destination);
  if (!Number.isFinite(distanceMeters)) return null;
  return Math.max(4, Math.ceil(distanceMeters / 330) + 2);
}

function hasOwn(values: Record<string, number | null> | undefined, id: string) {
  return Boolean(values && Object.prototype.hasOwnProperty.call(values, id));
}

function withinLimit(minutes: number | null | undefined, limit: number) {
  return typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 0 && minutes <= limit;
}

/** Choose a route mode independently per leg; transit and Uber are fallbacks. */
export function choosePlannerItineraryLegs(
  orderedLegKeys: string[],
  optionsByLeg: Record<string, PlannerLegOptions | null | undefined>,
  maxWalkPerLeg = PLANNER_LEG_MAX_WALK_MINUTES,
): Record<string, PlannerLegChoice> {
  const selected: Record<string, PlannerLegChoice> = {};
  for (const key of orderedLegKeys) {
    if (!Object.prototype.hasOwnProperty.call(optionsByLeg, key)) {
      selected[key] = { mode: null, durationMinutes: null, pending: true };
      continue;
    }
    const options = optionsByLeg[key];
    if (!options) {
      selected[key] = { mode: null, durationMinutes: null, pending: false };
      continue;
    }
    if (withinLimit(options.walking, maxWalkPerLeg)) {
      selected[key] = { mode: 'walking', durationMinutes: options.walking, pending: false };
    } else if (withinLimit(options.transit, PLANNER_LEG_MAX_TRANSIT_MINUTES)) {
      selected[key] = { mode: 'transit', durationMinutes: options.transit, pending: false };
    } else if (withinLimit(options.driving, PLANNER_LEG_MAX_UBER_MINUTES)) {
      selected[key] = { mode: 'driving', durationMinutes: options.driving, pending: false };
    } else {
      selected[key] = { mode: null, durationMinutes: null, pending: false };
    }
  }
  return selected;
}

/** Prefer a verified walk, then transit; use an <=35-minute drive only when neither works. */
export function selectPlannerLegCandidate(
  candidates: Venue[],
  origin: Venue,
  measurements: PlannerRouteMeasurements = {},
  shuffle = 0,
): PlannerLegSelection {
  if (!candidates.length) return { venue: null, mode: null, durationMinutes: null, confirmed: true };

  const nearestFirst = [...candidates].sort((first, second) =>
    plannerDistanceMeters(origin, first) - plannerDistanceMeters(origin, second),
  );
  const walkingChecked = nearestFirst.every((venue) => hasOwn(measurements.walking, venue.id));
  if (!walkingChecked) {
    return { venue: plannerShuffleCandidate(nearestFirst, shuffle), mode: null, durationMinutes: null, confirmed: false };
  }

  const walkable = nearestFirst
    .filter((venue) => withinLimit(measurements.walking?.[venue.id], PLANNER_LEG_MAX_WALK_MINUTES))
    .sort((first, second) =>
      Number(measurements.walking?.[first.id]) - Number(measurements.walking?.[second.id])
      || plannerDistanceMeters(origin, first) - plannerDistanceMeters(origin, second),
    );
  if (walkable.length) {
    const venue = plannerShuffleCandidate(walkable, shuffle);
    return {
      venue,
      mode: 'walking',
      durationMinutes: venue ? measurements.walking?.[venue.id] ?? null : null,
      confirmed: true,
    };
  }

  const transitChecked = nearestFirst.every((venue) => hasOwn(measurements.transit, venue.id));
  if (!transitChecked) {
    return { venue: plannerShuffleCandidate(nearestFirst, shuffle), mode: null, durationMinutes: null, confirmed: false };
  }
  const transitOptions = nearestFirst
    .filter((venue) => withinLimit(measurements.transit?.[venue.id], PLANNER_LEG_MAX_TRANSIT_MINUTES))
    .sort((first, second) =>
      Number(measurements.transit?.[first.id]) - Number(measurements.transit?.[second.id])
      || plannerDistanceMeters(origin, first) - plannerDistanceMeters(origin, second),
    );
  if (transitOptions.length) {
    const venue = plannerShuffleCandidate(transitOptions, shuffle);
    return {
      venue,
      mode: 'transit',
      durationMinutes: venue ? measurements.transit?.[venue.id] ?? null : null,
      confirmed: true,
    };
  }

  const drivingChecked = nearestFirst.every((venue) => hasOwn(measurements.driving, venue.id));
  if (!drivingChecked) {
    return { venue: plannerShuffleCandidate(nearestFirst, shuffle), mode: null, durationMinutes: null, confirmed: false };
  }

  const drivable = nearestFirst
    .filter((venue) => withinLimit(measurements.driving?.[venue.id], PLANNER_LEG_MAX_UBER_MINUTES))
    .sort((first, second) =>
      Number(measurements.driving?.[first.id]) - Number(measurements.driving?.[second.id])
      || plannerDistanceMeters(origin, first) - plannerDistanceMeters(origin, second),
    );
  const venue = plannerShuffleCandidate(drivable, shuffle);
  return {
    venue,
    mode: venue ? 'driving' : null,
    durationMinutes: venue ? measurements.driving?.[venue.id] ?? null : null,
    confirmed: true,
  };
}

export async function loadPlannerRouteMatrix(
  apiBase: string,
  origin: PlannerRouteOrigin,
  destinationPlaceIds: string[],
  mode: PlannerRouteMode,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<Record<string, number | null>> {
  const destinationIds = [...new Set(destinationPlaceIds)].slice(0, PLANNER_ROUTE_MATRIX_LIMIT);
  const hasPlaceOrigin = typeof origin === 'string' && /^ChI[\w-]+$/.test(origin);
  const hasCoordinateOrigin = typeof origin !== 'string'
    && Number.isFinite(origin?.latitude) && Math.abs(origin.latitude) <= 90
    && Number.isFinite(origin?.longitude) && Math.abs(origin.longitude) <= 180;
  if ((!hasPlaceOrigin && !hasCoordinateOrigin)
    || !destinationIds.length
    || destinationIds.some((id) => !/^ChI[\w-]+$/.test(id))) {
    throw new Error('Valid Google Place IDs are required for Planner routes.');
  }

  const url = new URL(`${apiBase.replace(/\/+$/, '')}/api/partner/planner-routes`);
  if (hasPlaceOrigin) {
    url.searchParams.set('originPlaceId', origin as string);
  } else if (typeof origin !== 'string') {
    url.searchParams.set('latitude', String(origin.latitude));
    url.searchParams.set('longitude', String(origin.longitude));
  }
  url.searchParams.set('destinationPlaceIds', destinationIds.join(','));
  url.searchParams.set('mode', mode === 'walking' ? 'walk' : mode === 'transit' ? 'transit' : 'drive');
  const response = await request(url.toString(), {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error('Planner route options are unavailable.');
  const payload = await response.json() as {
    routes?: Array<{ destinationId?: string; durationMinutes?: number | null }>;
  };
  if (!Array.isArray(payload.routes)) throw new Error('Planner route response is invalid.');
  const routesById = new Map(payload.routes.map((route) => [route.destinationId, route.durationMinutes]));
  return Object.fromEntries(destinationIds.map((id) => {
    const duration = routesById.get(id);
    return [
      id,
      typeof duration === 'number' && Number.isFinite(duration) && duration >= 0 ? duration : null,
    ];
  }));
}

export async function loadPlannerLegOptions(
  apiBase: string,
  origin: PlannerRouteOrigin,
  destinationPlaceId: string,
  signal: AbortSignal,
  request: typeof fetch = fetch,
): Promise<PlannerLegOptions> {
  const entries = await Promise.all((['walking', 'transit', 'driving'] as const).map(async (mode) => {
    try {
      const result = await loadPlannerRouteMatrix(
        apiBase,
        origin,
        [destinationPlaceId],
        mode,
        signal,
        request,
      );
      return [mode, result[destinationPlaceId] ?? null] as const;
    } catch {
      return [mode, null] as const;
    }
  }));
  return Object.fromEntries(entries) as PlannerLegOptions;
}
