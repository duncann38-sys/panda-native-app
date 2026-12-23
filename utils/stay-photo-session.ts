import type { Venue } from '@/data/venues';

const MAX_STORED_STAYS = 40;
const photoVenues = new Map<string, Venue>();

export function rememberStayPhotoVenue(venue: Venue) {
  photoVenues.delete(venue.id);
  photoVenues.set(venue.id, venue);
  if (photoVenues.size > MAX_STORED_STAYS) {
    const oldestId = photoVenues.keys().next().value;
    if (oldestId) photoVenues.delete(oldestId);
  }
}

export function getStayPhotoVenue(id: string): Venue | undefined {
  return photoVenues.get(id);
}
