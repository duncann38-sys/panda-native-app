type PlannerRideVenue = {
  name: string;
  fullAddress?: string;
  latitude?: number;
  longitude?: number;
};

export type PlannerRideCoordinates = {
  latitude: number;
  longitude: number;
} | null | undefined;

function hasCoordinates(latitude?: number, longitude?: number) {
  return Number.isFinite(latitude)
    && Number.isFinite(longitude)
    && Math.abs(latitude!) <= 90
    && Math.abs(longitude!) <= 180;
}

/** Build an Uber universal link for the first Planner stop and the user's current pickup. */
export function buildPlannerUberLink(
  destination: PlannerRideVenue,
  pickup?: PlannerRideCoordinates,
) {
  const params = new URLSearchParams({ action: 'setPickup' });
  const hasDestinationCoordinates = hasCoordinates(destination.latitude, destination.longitude);

  if (hasCoordinates(pickup?.latitude, pickup?.longitude)) {
    params.set('pickup[latitude]', String(pickup!.latitude));
    params.set('pickup[longitude]', String(pickup!.longitude));
  }

  if (hasDestinationCoordinates) {
    params.set('dropoff[latitude]', String(destination.latitude));
    params.set('dropoff[longitude]', String(destination.longitude));
  } else if (destination.fullAddress?.trim()) {
    params.set('dropoff[formatted_address]', destination.fullAddress.trim());
  } else {
    return null;
  }

  if (destination.name.trim()) params.set('dropoff[nickname]', destination.name.trim());
  return `https://m.uber.com/ul/?${params.toString()}`;
}
