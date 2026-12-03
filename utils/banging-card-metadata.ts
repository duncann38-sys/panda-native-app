import type { Venue } from '@/data/venues';

type BangingCardVenue = Pick<
  Venue,
  'distance' | 'distanceMeters' | 'type' | 'category'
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
  const distance = usableLabel(venue.distance)
    || (Number.isFinite(venue.distanceMeters) && venue.distanceMeters > 0
      ? formatDistance(venue.distanceMeters)
      : '');
  if (!distance) return '';
  return /(?:~|≈|approx(?:imately)?|estimate)/i.test(distance) ? distance : `Approx. ${distance}`;
}

export function bangingCardCuisineLabel(venue: BangingCardVenue): string {
  return usableLabel(venue.type) || venue.category;
}
