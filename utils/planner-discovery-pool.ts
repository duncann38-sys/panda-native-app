import type { Venue } from '@/data/venues';
import type { PlannerMorningOption, PlannerRuleMode, PlannerServiceFacts } from './planner-rules';
import { plannerVenueOpenForSlot } from './planner-schedule';

export type PlannerCandidateFacts = PlannerServiceFacts & { openByStop: Record<string, boolean> };

/** Build Planner role and hours facts from the same live results shown in Discovery. */
export function plannerCandidateFactsFromDiscovery(
  venue: Venue,
  mode: PlannerRuleMode,
  stopLabels: string[],
  morningOption: PlannerMorningOption,
  now = new Date(),
): PlannerCandidateFacts {
  const tags = new Set(venue.discoveryCategories ?? []);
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
    openByStop: Object.fromEntries(stopLabels.map((label) => [
      label,
      !venue.cached && plannerVenueOpenForSlot(
        { openNow: venue.openNow, openingHours: venue.openingHours },
        mode,
        label,
        morningOption,
        now,
      ),
    ])),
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
            ...(existing.discoveryCategories ?? []),
            ...(venue.discoveryCategories ?? []),
          ])],
          openingHours: venue.openingHours?.length ? venue.openingHours : existing.openingHours,
        }
      : venue);
  }
  return [...byId.values()];
}
