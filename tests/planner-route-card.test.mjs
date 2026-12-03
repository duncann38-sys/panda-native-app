import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const routeCard = await readFile(new URL('../components/PlannerRouteCard.tsx', import.meta.url), 'utf8');
const plannerSheet = await readFile(new URL('../components/PandaPlannerSheet.tsx', import.meta.url), 'utf8');

test('Planner route screen shows an explicitly labelled straight-line walking fallback', () => {
  assert.match(routeCard, /estimatePlannerWalkingMinutes\(leg\.origin, leg\.destination\)/);
  assert.match(routeCard, /≈\$\{walk\} estimate/);
  assert.match(routeCard, /straight-line walk estimate/);
});

test('View Route requests walking and transit, not per-stop Uber routes', () => {
  assert.match(routeCard, /\['walking', 'transit'\]/);
  assert.doesNotMatch(routeCard, /\['walking', 'transit', 'driving'\]/);
  assert.doesNotMatch(routeCard, /planner-route-uber-\$\{leg\.stopNumber\}/);
  assert.match(routeCard, /planner-route-transit-\$\{leg\.stopNumber\}/);
});

test('normal Directions opens the Planner route estimates instead of skipping to Maps', () => {
  const directions = plannerSheet.match(/testID=\{`planner-stop-directions-\$\{index \+ 1\}`\}[\s\S]{0,400}/)?.[0] || '';
  assert.match(directions, /setRouteCardOpen\(true\)/);
  assert.doesNotMatch(directions, /openStopDirections/);
});
