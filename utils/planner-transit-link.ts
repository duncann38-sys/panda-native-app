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

/** Open transit directions between adjacent Planner stops, never from device GPS. */
export function buildPlannerTransitLink(origin: PlannerRouteStop, destination: PlannerRouteStop) {
  if (!hasCoordinates(origin) || !hasCoordinates(destination)) return null;
  const params = new URLSearchParams({
    api: '1',
    origin: `${origin.latitude},${origin.longitude}`,
    destination: `${destination.latitude},${destination.longitude}`,
    travelmode: 'transit',
  });
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}
