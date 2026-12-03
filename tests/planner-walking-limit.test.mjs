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
const { PLANNER_MAX_WALK_MINUTES, plannerWalkWithinLimit } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);
const planner = await readFile(new URL('../components/PandaPlannerSheet.tsx', import.meta.url), 'utf8');
const map = await readFile(new URL('../app/(tabs)/map.tsx', import.meta.url), 'utf8');
const routeSheet = await readFile(new URL('../components/PandaRouteSheet.tsx', import.meta.url), 'utf8');

test('Planner walking routes stop at 40 minutes', () => {
  assert.equal(PLANNER_MAX_WALK_MINUTES, 40);
  assert.equal(plannerWalkWithinLimit(40), true);
  assert.equal(plannerWalkWithinLimit(40.1), false);
  assert.equal(plannerWalkWithinLimit(55), false);
});

test('Planner applies the limit to phone-to-stop and stop-to-stop walks only', () => {
  assert.match(map, /walkingLimitMinutes=\{plannerContextAvailable \? PLANNER_MAX_WALK_MINUTES : undefined\}/);
  assert.match(map, /walkingLimitExceeded=\{plannerWalkingRouteOverLimit\}/);
  assert.match(map, /walkingRoute\.durationMinutes <= PLANNER_MAX_WALK_MINUTES/);
  assert.match(routeSheet, /This Planner walk exceeds \$\{walkingLimitMinutes\} minutes/);
  assert.match(routeSheet, /disabled=\{choice === 'walking' && walkingOverLimit\}/);
  assert.match(planner, /Walking directions/);
  assert.match(planner, /buildPlannerUberLink\(firstStop, coordinates\)/);
});

test('Planner venue result cards hide photo dots without changing the gallery', () => {
  assert.match(planner, /showPagination=\{false\}/);
  assert.match(routeSheet, /Walk/);
  assert.match(routeSheet, /Transit/);
});
