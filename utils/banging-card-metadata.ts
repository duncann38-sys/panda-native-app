import type { Venue } from '@/data/venues';

type BangingCardVenue = Pick<
  Venue,
  'walkingTime' | 'distance' | 'distanceMeters' | 'bangingTransitMinutes' | 'bangingTransitEstimated' | 'type' | 'category'
>;

function usableLabel(value: string | undefined): string {
  const label = value?.trim();
  if (!label || /^(?:[-–—]|n\/a)$/i.test(label) || /not available|unavailable|directions/i.test(label)) return '';
  return label;
}

function formatDistance(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.max(25, Math.round(meters / 25) * 25)} m`;
}

export function bangingCardTravelLabel(venue: BangingCardVenue): string {
  const routeLabel = usableLabel(venue.walkingTime) || usableLabel(venue.distance);
  if (routeLabel) {
    const alreadyEstimated = /(?:~|approx(?:imately)?|estimate)/i.test(routeLabel);
    return venue.bangingTransitEstimated && !alreadyEstimated ? `Approx. ${routeLabel}` : routeLabel;
  }

  if (Number.isFinite(venue.bangingTransitMinutes) && venue.bangingTransitMinutes! > 0) {
    const minutes = `${Math.round(venue.bangingTransitMinutes!)} min walk`;
    return venue.bangingTransitEstimated ? `Approx. ${minutes}` : minutes;
  }

  if (Number.isFinite(venue.distanceMeters) && venue.distanceMeters > 0) {
    const distance = formatDistance(venue.distanceMeters);
    return venue.bangingTransitEstimated ? `Approx. ${distance}` : distance;
  }

  return '';
}

export function bangingCardCuisineLabel(venue: BangingCardVenue): string {
  return usableLabel(venue.type) || venue.category;
}
