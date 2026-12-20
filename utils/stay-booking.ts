import type { Venue } from '@/data/venues';

export type StayBookingDestination = { url: string; source: 'property' | 'booking_search' };

/** Prefer the property’s own website; otherwise send the guest to a room-search page. */
export function stayBookingDestination(venue: Pick<Venue, 'id' | 'name' | 'fullAddress' | 'neighborhood' | 'website' | 'mapsUri'>): StayBookingDestination {
  const website = (venue.website || '').trim();
  const isHttpUrl = /^https?:\/\//i.test(website);
  let isMapsPage = website === venue.mapsUri;
  if (isHttpUrl) {
    try {
      const parsed = new URL(website);
      isMapsPage = isMapsPage
        || /(^|\.)maps\.app\.goo\.gl$/i.test(parsed.hostname)
        || /^maps\.google\./i.test(parsed.hostname)
        || parsed.hostname === 'maps.googleapis.com'
        || (/google\./i.test(parsed.hostname) && parsed.pathname.startsWith('/maps'));
    } catch {
      isMapsPage = true;
    }
  }
  if (isHttpUrl && !isMapsPage) return { url: website, source: 'property' };
  const place = [venue.name, venue.fullAddress || venue.neighborhood].filter(Boolean).join(', ');
  return {
    url: 'https://www.booking.com/searchresults.html?ss=' + encodeURIComponent(place),
    source: 'booking_search',
  };
}

export function airbnbSearchUrl(area: string): string {
  const location = area.trim() || 'London';
  return 'https://www.airbnb.com/s/' + encodeURIComponent(location) + '/homes';
}
