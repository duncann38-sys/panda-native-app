import type { Venue } from '@/data/venues';

export type StayBookingDestination = { url: string; source: 'expedia_rate' | 'expedia_search' };
type StayDates = { checkin?: string; checkout?: string; adults?: number };

function trustedExpediaUrl(value?: string) {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    const host = parsed.hostname.toLowerCase();
    const allowed = host === 'expedia.com' || host.endsWith('.expedia.com')
      || host === 'expedia.co.uk' || host.endsWith('.expedia.co.uk');
    return parsed.protocol === 'https:' && allowed ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function expediaSearchUrl(destination: string, dates?: StayDates): string {
  const url = new URL('https://www.expedia.co.uk/Hotel-Search');
  url.searchParams.set('destination', destination.trim() || 'London');
  if (dates?.checkin && /^\d{4}-\d{2}-\d{2}$/.test(dates.checkin)) url.searchParams.set('startDate', dates.checkin);
  if (dates?.checkout && /^\d{4}-\d{2}-\d{2}$/.test(dates.checkout)) url.searchParams.set('endDate', dates.checkout);
  const adults = Number(dates?.adults ?? 2);
  url.searchParams.set('adults', String(Number.isInteger(adults) ? Math.max(1, Math.min(8, adults)) : 2));
  url.searchParams.set('rooms', '1');
  return url.toString();
}

export function stayBookingDestination(venue: Pick<Venue, 'id' | 'name' | 'fullAddress' | 'neighborhood' | 'website' | 'mapsUri' | 'stayAvailability'>): StayBookingDestination {
  const offerUrl = trustedExpediaUrl(venue.stayAvailability?.bookingUrl);
  if (offerUrl) return { url: offerUrl, source: 'expedia_rate' };
  const place = [venue.name, venue.fullAddress || venue.neighborhood].filter(Boolean).join(', ');
  return { url: expediaSearchUrl(place || venue.name, venue.stayAvailability), source: 'expedia_search' };
}

export function airbnbSearchUrl(area: string, dates?: StayDates): string {
  const location = area.trim() || 'London';
  const url = new URL('https://www.airbnb.com/s/' + encodeURIComponent(location) + '/homes');
  if (dates?.checkin && /^\d{4}-\d{2}-\d{2}$/.test(dates.checkin)) url.searchParams.set('checkin', dates.checkin);
  if (dates?.checkout && /^\d{4}-\d{2}-\d{2}$/.test(dates.checkout)) url.searchParams.set('checkout', dates.checkout);
  const adults = Number(dates?.adults ?? 2);
  url.searchParams.set('adults', String(Number.isInteger(adults) ? Math.max(1, Math.min(8, adults)) : 2));
  return url.toString();
}
