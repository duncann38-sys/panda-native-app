type PlannerRouteStop = {
  latitude?: number;
  longitude?: number;
};

function hasCoordinates(stop: PlannerRouteStop) {
  return Number.isFinite(stop.latitude)
    && Number.isFinite(stop.longitude)
    && Math.abs(stop.latitude!) <= 90
    && Math.abs(stop.longitude!) <= 180;
}

/** Open Google Maps directions between adjacent Planner stops. */
export function buildPlannerDirectionsLink(
  origin: PlannerRouteStop,
  destination: PlannerRouteStop,
  travelMode: 'walking' | 'transit' = 'walking',
) {
  if (!hasCoordinates(origin) || !hasCoordinates(destination)) return null;
  const params = new URLSearchParams({
    api: '1',
    origin: `${origin.latitude},${origin.longitude}`,
    destination: `${destination.latitude},${destination.longitude}`,
    travelmode: travelMode,
  });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}

/** Open transit directions between adjacent Planner stops, never from device GPS. */
export function buildPlannerTransitLink(origin: PlannerRouteStop, destination: PlannerRouteStop) {
  return buildPlannerDirectionsLink(origin, destination, 'transit');
}

/** Open walking directions between adjacent Planner stops, never from device GPS. */
export function buildPlannerWalkingLink(origin: PlannerRouteStop, destination: PlannerRouteStop) {
  return buildPlannerDirectionsLink(origin, destination, 'walking');
}
