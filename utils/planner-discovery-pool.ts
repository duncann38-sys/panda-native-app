import type { Venue } from '@/data/venues';
import type { PlannerServiceFacts } from './planner-rules';

export type PlannerCandidateFacts = PlannerServiceFacts;

/** Build role facts from the same live results shown in Discovery. */
export function plannerCandidateFactsFromDiscovery(
  venue: Venue,
): PlannerCandidateFacts {
  const tags = new Set(Array.isArray(venue.discoveryCategories) ? venue.discoveryCategories : []);
  const typeText = `${venue.category} ${venue.type} ${venue.feature} ${venue.name}`.toLowerCase();
  const servesBreakfast = tags.has('Breakfast') || /\bbreakfast\b/.test(typeText);
  const servesBrunch = tags.has('Brunch') || /\bbrunch\b/.test(typeText);
  const servesLunch = tags.has('Lunch') || /\blunch\b/.test(typeText);
  const servesDinner = tags.has('Dinner') ? true : undefined;
  const servesCocktails = tags.has('Drinks') || tags.has('Bar') || tags.has('Pubs');
  return {
    servesBreakfast: servesBreakfast || undefined,
    servesBrunch: servesBrunch || undefined,
    servesLunch: servesLunch || undefined,
    servesDinner,
    servesCocktails: servesCocktails || undefined,
  };
}

/** Keep Discovery results as Planner's base pool and enrich duplicates with supplemental facts. */
export function mergePlannerVenueSources(discovery: Venue[], supplemental: Venue[]): Venue[] {
  const byId = new Map(discovery.map((venue) => [venue.id, venue]));
  for (const venue of supplemental) {
    const existing = byId.get(venue.id);
    byId.set(venue.id, existing
      ? {
          ...existing,
          ...venue,
          discoveryCategories: [...new Set([
            ...(Array.isArray(existing.discoveryCategories) ? existing.discoveryCategories : []),
            ...(Array.isArray(venue.discoveryCategories) ? venue.discoveryCategories : []),
          ])],
          openingHours: venue.openingHours?.length ? venue.openingHours : existing.openingHours,
        }
      : venue);
  }
  return [...byId.values()];
}
