import type { PlannerLocationSelection } from './planner-location-search';

export type PlannerReturnContext = {
  planIds: string;
  lockedStops: string;
  locationSelection: PlannerLocationSelection | null;
  morningOption: 'on-the-go' | 'proper-brekkie';
  savedAt: number;
};

let pendingContext: PlannerReturnContext | null = null;

export function savePlannerReturnContext(
  context: Omit<PlannerReturnContext, 'savedAt'>,
  now = Date.now(),
) {
  pendingContext = { ...context, savedAt: now };
}

export function takePlannerReturnContext(planIds: string, now = Date.now()) {
  const current = pendingContext;
  if (!current) return null;
  pendingContext = null;
  if (now - current.savedAt > 10 * 60_000 || current.planIds !== planIds) return null;
  return current;
}

export function clearPlannerReturnContext() {
  pendingContext = null;
}
