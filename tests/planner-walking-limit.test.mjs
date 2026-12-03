import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-walking-route.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { PLANNER_MAX_WALK_MINUTES, loadPlannerOriginWalkingRoute, plannerWalkWithinLimit } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);
const transitBuilt = await build({
  entryPoints: [new URL('../utils/planner-transit-link.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { buildPlannerTransitLink, buildPlannerWalkingLink } = await import(
  `data:text/javascript;base64,${Buffer.from(transitBuilt.outputFiles[0].text).toString('base64')}`
);
const planner = await readFile(new URL('../components/PandaPlannerSheet.tsx', import.meta.url), 'utf8');
const map = await readFile(new URL('../app/(tabs)/map.tsx', import.meta.url), 'utf8');
const routeSheet = await readFile(new URL('../components/PandaRouteSheet.tsx', import.meta.url), 'utf8');
const plannerRouteCard = await readFile(new URL('../components/PlannerRouteCard.tsx', import.meta.url), 'utf8');

test('Planner walking routes stop at 40 minutes', () => {
  assert.equal(PLANNER_MAX_WALK_MINUTES, 40);
  assert.equal(plannerWalkWithinLimit(40), true);
  assert.equal(plannerWalkWithinLimit(40.1), false);
  assert.equal(plannerWalkWithinLimit(55), false);
});

test('current-location Planner verifies the actual phone-to-first-stop walking time', async () => {
  let requestedUrl = '';
  const route = await loadPlannerOriginWalkingRoute(
    { id: 'ChItest', latitude: 51.52, longitude: -0.12 },
    { latitude: 51.5, longitude: -0.1 },
    'https://panda.example',
    new AbortController().signal,
    async (url) => {
      requestedUrl = url;
      return { ok: true, json: async () => ({ durationMinutes: 39, distanceMeters: 2700 }) };
    },
  );
  const parsed = new URL(requestedUrl);
  assert.equal(parsed.searchParams.get('latitude'), '51.5');
  assert.equal(parsed.searchParams.get('longitude'), '-0.1');
  assert.equal(route.durationMinutes, 39);
  assert.equal(plannerWalkWithinLimit(route.durationMinutes), true);

  const longWalk = await loadPlannerOriginWalkingRoute(
    { id: 'ChItest', latitude: 51.52, longitude: -0.12 },
    { latitude: 51.5, longitude: -0.1 },
    'https://panda.example',
    new AbortController().signal,
    async () => ({ ok: true, json: async () => ({ durationMinutes: 68, distanceMeters: 5100 }) }),
  );
  assert.equal(plannerWalkWithinLimit(longWalk.durationMinutes), false);
});

test('the shared map keeps its existing walking-limit behavior without Planner changes', () => {
  assert.match(map, /walkingLimitMinutes=\{plannerContextAvailable \? PLANNER_MAX_WALK_MINUTES : undefined\}/);
  assert.match(map, /walkingLimitExceeded=\{plannerWalkingRouteOverLimit\}/);
  assert.match(map, /walkingRoute\.durationMinutes <= PLANNER_MAX_WALK_MINUTES/);
  assert.match(routeSheet, /This Planner walk exceeds \$\{walkingLimitMinutes\} minutes/);
  assert.match(routeSheet, /disabled=\{choice === 'walking' && walkingOverLimit\}/);
  assert.match(planner, /25-minute walk between stops/);
  assert.match(planner, /buildPlannerUberLink\(uberTargetVenue, phoneCoordinates\)/);
  assert.match(planner, /phoneOrigin=\{phoneCoordinates\}/);
  assert.match(planner, /estimatePlannerWalkingMinutes/);
  assert.match(planner, /setRouteCardOpen\(true\)/);
  assert.match(plannerRouteCard, /buildPlannerWalkingLink/);
  assert.match(plannerRouteCard, /PLANNER_LEG_MAX_WALK_MINUTES/);
  assert.match(plannerRouteCard, /PLANNER_LEG_MAX_TRANSIT_MINUTES/);
  assert.match(plannerRouteCard, /planner-route-uber-target/);
  assert.doesNotMatch(plannerRouteCard, /planner-route-uber-\$\{leg\.stopNumber\}/);
  assert.match(map, /if \(!leg\.overLimit\) return null/);
  assert.match(map, /buildPlannerTransitLink\(origin, destination\)/);
});

test('over-limit stop-to-stop walks link to transit between those stops', () => {
  const origin = { latitude: 51.515, longitude: -0.13 };
  const destination = { latitude: 51.49, longitude: -0.16 };
  const link = new URL(buildPlannerTransitLink(origin, destination));
  assert.equal(link.searchParams.get('travelmode'), 'transit');
  assert.equal(link.searchParams.get('origin'), '51.515,-0.13');
  assert.equal(link.searchParams.get('destination'), '51.49,-0.16');
  assert.equal(buildPlannerTransitLink(origin, { latitude: undefined, longitude: -0.16 }), null);
});

test('Planner walking link carries explicit origins and destinations when opened from route details', () => {
  const origin = { latitude: 51.515, longitude: -0.13 };
  const destination = { latitude: 51.49, longitude: -0.16 };
  const link = new URL(buildPlannerWalkingLink(origin, destination));
  assert.equal(link.searchParams.get('travelmode'), 'walking');
  assert.equal(link.searchParams.get('origin'), '51.515,-0.13');
  assert.equal(link.searchParams.get('destination'), '51.49,-0.16');
  assert.equal(buildPlannerWalkingLink(origin, { latitude: undefined, longitude: -0.16 }), null);
});

test('Planner venue result cards hide photo dots without changing the gallery', () => {
  assert.match(planner, /showPagination=\{false\}/);
  assert.match(routeSheet, /Walk/);
  assert.match(routeSheet, /Transit/);
});
