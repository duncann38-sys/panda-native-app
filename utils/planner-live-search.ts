export type PlannerSearchCoordinates = { latitude: number; longitude: number };
export type PlannerSearchMode = 'morning' | 'lunch' | 'night';
export type PlannerSearchMorningOption = 'on-the-go' | 'proper-brekkie';
export type PlannerSearchStage = 'near' | 'wide';

export const PLANNER_SEARCH_TARGET_VENUES = 60;

export function plannerSearchRequestUrl(
  apiBase: string,
  options: {
    mode: PlannerSearchMode;
    area: string;
    coordinates?: PlannerSearchCoordinates | null;
    morningOption?: PlannerSearchMorningOption;
    stage?: PlannerSearchStage;
  },
) {
  const url = new URL(`${apiBase.replace(/\/+$/, '')}/api/partner/venues`);
  url.searchParams.set('planner_pool', '1');
  url.searchParams.set('mode', options.mode);
  url.searchParams.set('stage', options.stage || 'near');
  if (options.mode === 'morning') {
    url.searchParams.set('morningOption', options.morningOption || 'on-the-go');
  }

  const area = options.area.trim();
  if (area) {
    url.searchParams.set('area', area);
  } else if (options.coordinates
    && Number.isFinite(options.coordinates.latitude)
    && Number.isFinite(options.coordinates.longitude)) {
    url.searchParams.set('latitude', String(options.coordinates.latitude));
    url.searchParams.set('longitude', String(options.coordinates.longitude));
  }
  return url.toString();
}
