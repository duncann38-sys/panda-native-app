import type { Venue } from '@/data/venues';

export type StayBookingDestination = {
  url: string;
  source: 'expedia_rate' | 'property_website' | 'expedia_search';
};
type StayDates = { checkin?: string; checkout?: string; adults?: number };

export function normalizeStayWebUrl(value?: string): string | null {
  const input = value?.trim();
  if (!input || /^[a-z][a-z\d+.-]*:/i.test(input) && !/^https?:\/\//i.test(input)) return null;
  const withScheme = input.startsWith('//')
    ? 'https:' + input
    : /^https?:\/\//i.test(input) ? input : 'https://' + input;
  try {
    const parsed = new URL(withScheme);
    const host = parsed.hostname.toLowerCase();
    const isPrivateIpv4 = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host);
    if (
      !['http:', 'https:'].includes(parsed.protocol)
      || parsed.username
      || parsed.password
      || !host.includes('.')
      || host === 'localhost'
      || host.endsWith('.localhost')
      || host.endsWith('.local')
      || isPrivateIpv4
      || host === 'maps.google.com'
      || host === 'google.com' && /\/maps(?:\/|$)/i.test(parsed.pathname)
    ) return null;
    parsed.protocol = 'https:';
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeExpediaBookingUrl(value?: string): string | null {
  const normalized = normalizeStayWebUrl(value);
  if (!normalized) return null;
  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    const allowed = host === 'expedia.com' || host.endsWith('.expedia.com')
      || host === 'expedia.co.uk' || host.endsWith('.expedia.co.uk');
    return allowed ? parsed.toString() : null;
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

export function stayBookingDestination(
  venue: Pick<Venue, 'id' | 'name' | 'fullAddress' | 'neighborhood' | 'website' | 'mapsUri' | 'stayAvailability'>,
  dates?: StayDates,
): StayBookingDestination {
  const offerUrl = normalizeExpediaBookingUrl(venue.stayAvailability?.bookingUrl);
  if (offerUrl) return { url: offerUrl, source: 'expedia_rate' };
  const propertyUrl = normalizeStayWebUrl(venue.website);
  if (propertyUrl) return { url: propertyUrl, source: 'property_website' };
  const place = [venue.name, venue.fullAddress || venue.neighborhood].filter(Boolean).join(', ');
  return { url: expediaSearchUrl(place || venue.name, dates ?? venue.stayAvailability), source: 'expedia_search' };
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
