import type { Venue } from '@/data/venues';

const UK_POSTCODE_OUTWARD_PATTERN = /\b((?:GIR)|(?:[A-PR-UWYZ][0-9][0-9A-HJKPSTUW]?)|(?:[A-PR-UWYZ][A-HK-Y][0-9][0-9ABEHMNPRVWXY]?))\s*[0-9][ABD-HJLNP-UW-Z]{2}\b/i;
const UK_OUTWARD_ONLY_PATTERN = /\b((?:[A-Z]{1,2}\d[A-Z\d]?))\b/;

export function extractUkPostcodeArea(address?: string | null): string | null {
  if (typeof address !== 'string' || !address.trim()) return null;
  const fullMatch = address.match(UK_POSTCODE_OUTWARD_PATTERN);
  if (fullMatch?.[1]) return fullMatch[1].toUpperCase();
  return null;
}

export function derivePandaMeArea(
  address?: string | null,
  fallbackNeighborhood?: string | null,
): string {
  const postcodeArea = extractUkPostcodeArea(address);
  const fallback = typeof fallbackNeighborhood === 'string' ? fallbackNeighborhood.trim() : '';

  if (postcodeArea) {
    // If fallback is already a descriptive neighbourhood (not a conflicting UK postcode like SW8 vs SW3), keep it.
    if (fallback && fallback.toLowerCase() !== 'nearby') {
      const fallbackPostcode = fallback.match(UK_OUTWARD_ONLY_PATTERN)?.[1]?.toUpperCase();
      if (fallbackPostcode && fallbackPostcode !== postcodeArea) {
        return postcodeArea;
      }
      if (!fallbackPostcode && !/\d/.test(fallback)) {
        return fallback;
      }
    }
    return postcodeArea;
  }

  if (fallback && fallback.toLowerCase() !== 'nearby') return fallback;

  if (typeof address === 'string' && address.trim()) {
    const parts = address
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part && !/^(uk|united kingdom)$/i.test(part));
    if (parts.length >= 2) {
      const candidate = parts[parts.length - 1]
        .replace(UK_POSTCODE_OUTWARD_PATTERN, '')
        .trim();
      if (candidate) return candidate;
    }
  }

  return '';
}

export function sanitizeFavouriteVenueForDisplay(venue: Venue): Venue {
  const walkingTime = typeof venue.walkingTime === 'string' ? venue.walkingTime.trim() : '';
  if (!walkingTime || /travel details unavailable/i.test(walkingTime)) {
    return { ...venue, walkingTime: '' };
  }
  return venue;
}
