type UberDestination = {
  formattedAddress?: string | null;
  name: string;
  lat?: number | null;
  lng?: number | null;
};

export function buildUberRideLink(destination: UberDestination): string | null {
  const address = destination.formattedAddress?.trim() || destination.name.trim();
  if (!address) return null;
  const hasCoordinates = (
    typeof destination.lat === 'number'
    && Number.isFinite(destination.lat)
    && Math.abs(destination.lat) <= 90
    && typeof destination.lng === 'number'
    && Number.isFinite(destination.lng)
    && Math.abs(destination.lng) <= 180
  );
  const dropoff = hasCoordinates
    ? `dropoff[latitude]=${destination.lat}&dropoff[longitude]=${destination.lng}&dropoff[formatted_address]=${encodeURIComponent(address)}`
    : `dropoff[formatted_address]=${encodeURIComponent(address)}`;
  return `https://m.uber.com/ul/?action=setPickup&pickup=my_location&${dropoff}`;
}
