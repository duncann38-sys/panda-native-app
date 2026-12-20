import type { Venue } from '@/data/venues';

export function buildVenueShareContent(
  venue: Pick<Venue, 'name' | 'fullAddress' | 'rating' | 'mapsUri'>,
) {
  const name = String(venue.name ?? '').trim() || 'A place I found on Panda';
  const address = String(venue.fullAddress ?? '').trim();
  const rating = Number.parseFloat(String(venue.rating ?? ''));
  const mapsUri = String(venue.mapsUri ?? '').trim()
    || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([name, address].filter(Boolean).join(' '))}`;

  return {
    title: name,
    message: [
      name,
      address && address !== name ? address : undefined,
      Number.isFinite(rating) && rating > 0 && rating <= 5
        ? `Panda rating: ${rating.toFixed(1)}/5`
        : undefined,
      mapsUri,
    ].filter((line): line is string => Boolean(line)).join('\n'),
  };
}
