import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-route-matrix.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { choosePlannerItineraryLegs, loadPlannerLegOptions, loadPlannerRouteMatrix, selectPlannerLegCandidate } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

const origin = { id: 'origin', latitude: 51.5000, longitude: -0.1000 };
const venue = (id, latitude, longitude) => ({
  id,
  latitude,
  longitude,
  name: id,
  category: 'Restaurant',
  type: 'Restaurant',
  feature: 'Restaurant',
  distanceMeters: 0,
});

test('Planner selects the nearest verified walking venue under 40 minutes', () => {
  const nearest = venue('near', 51.5010, -0.1);
  const farther = venue('far', 51.5030, -0.1);
  const result = selectPlannerLegCandidate(
    [farther, nearest],
    origin,
    {
      walking: { near: 32, far: 18 },
      transit: { near: 8, far: 7 },
      driving: { near: 3, far: 5 },
    },
  );
  assert.equal(result.venue.id, 'far');
  assert.equal(result.mode, 'walking');
  assert.equal(result.durationMinutes, 18);
  assert.equal(result.confirmed, true);
});

test('Planner uses transit before a drive when walks exceed 40 minutes', () => {
  const near = venue('near', 51.5010, -0.1);
  const farther = venue('far', 51.5030, -0.1);
  const result = selectPlannerLegCandidate(
    [near, farther],
    origin,
    {
      walking: { near: 43, far: 55 },
      transit: { near: 28, far: 38 },
      driving: { near: 5, far: 8 },
    },
  );
  assert.equal(result.venue.id, 'near');
  assert.equal(result.mode, 'transit');
  assert.equal(result.durationMinutes, 28);
});

test('Planner only falls back to a drive within 35 minutes after walking and transit are exhausted', () => {
  const near = venue('near', 51.5010, -0.1);
  const farther = venue('far', 51.5030, -0.1);
  const allowed = selectPlannerLegCandidate(
    [near, farther],
    origin,
    {
      walking: { near: 43, far: 55 },
      transit: { near: 61, far: 75 },
      driving: { near: 42, far: 27 },
    },
  );
  assert.equal(allowed.venue.id, 'far');
  assert.equal(allowed.mode, 'driving');
  assert.equal(allowed.durationMinutes, 27);

  const rejected = selectPlannerLegCandidate(
    [near, farther],
    origin,
    {
      walking: { near: 43, far: 55 },
      transit: { near: 61, far: 75 },
      driving: { near: 36, far: 48 },
    },
  );
  assert.equal(rejected.venue, null);
  assert.equal(rejected.confirmed, true);
});

test('Planner keeps a provisional nearest venue while route verification is pending', () => {
  const near = venue('near', 51.5010, -0.1);
  const farther = venue('far', 51.5030, -0.1);
  const result = selectPlannerLegCandidate([farther, near], origin, {});
  assert.equal(result.venue.id, 'near');
  assert.equal(result.confirmed, false);
});

test('Planner route requests include transit as a separate option', async () => {
  let requestedUrl = '';
  await loadPlannerRouteMatrix(
    'https://panda.example',
    'ChIorigin',
    ['ChIdestination'],
    'transit',
    new AbortController().signal,
    async (url) => {
      requestedUrl = String(url);
      return { ok: true, json: async () => ({ routes: [{ destinationId: 'ChIdestination', durationMinutes: 22 }] }) };
    },
  );
  assert.equal(new URL(requestedUrl).searchParams.get('mode'), 'transit');
});

test('route matrix requests carry only bounded candidate IDs and normalize results', async () => {
  let requestedUrl = '';
  const routes = await loadPlannerRouteMatrix(
    'https://panda.example/',
    'ChIorigin',
    ['ChIone', 'ChItwo'],
    'driving',
    new AbortController().signal,
    async (url) => {
      requestedUrl = String(url);
      return {
        ok: true,
        json: async () => ({
          routes: [
            { destinationId: 'ChItwo', durationMinutes: 35 },
            { destinationId: 'ChIone', durationMinutes: null },
          ],
        }),
      };
    },
  );
  const parsed = new URL(requestedUrl);
  assert.equal(parsed.pathname, '/api/partner/planner-routes');
  assert.equal(parsed.searchParams.get('mode'), 'drive');
  assert.equal(parsed.searchParams.get('originPlaceId'), 'ChIorigin');
  assert.deepEqual(routes, { ChIone: null, ChItwo: 35 });
});

test('Planner applies one 30-minute walking allowance across the full itinerary', () => {
  const selected = choosePlannerItineraryLegs(
    ['origin|coffee', 'coffee|breakfast', 'breakfast|lunch'],
    {
      'origin|coffee': { walking: 17, transit: 12, driving: 5 },
      'coffee|breakfast': { walking: 12, transit: 18, driving: 6 },
      'breakfast|lunch': { walking: 6, transit: 20, driving: 7 },
    },
  );
  assert.deepEqual(selected, {
    'origin|coffee': { mode: 'walking', durationMinutes: 17, pending: false },
    'coffee|breakfast': { mode: 'walking', durationMinutes: 12, pending: false },
    'breakfast|lunch': { mode: 'transit', durationMinutes: 20, pending: false },
  });
});

test('pending route checks stay pending without removing their already-selected venue', () => {
  const selected = choosePlannerItineraryLegs(['origin|venue'], {});
  assert.deepEqual(selected['origin|venue'], { mode: null, durationMinutes: null, pending: true });
});

test('the first Planner route can use current-location coordinates', async () => {
  let requestedUrl = '';
  await loadPlannerRouteMatrix(
    'https://panda.example',
    { latitude: 51.46, longitude: -0.16 },
    ['ChIdestination'],
    'walking',
    new AbortController().signal,
    async (url) => {
      requestedUrl = String(url);
      return { ok: true, json: async () => ({ routes: [{ destinationId: 'ChIdestination', durationMinutes: 11 }] }) };
    },
  );
  const parsed = new URL(requestedUrl);
  assert.equal(parsed.searchParams.get('latitude'), '51.46');
  assert.equal(parsed.searchParams.get('longitude'), '-0.16');
  assert.equal(parsed.searchParams.has('originPlaceId'), false);
});

test('walking, transit, and Uber options start together and return independently', async () => {
  const requestedModes = [];
  const options = await loadPlannerLegOptions(
    'https://panda.example',
    { latitude: 51.46, longitude: -0.16 },
    'ChIdestination',
    new AbortController().signal,
    async (url) => {
      const mode = new URL(String(url)).searchParams.get('mode');
      requestedModes.push(mode);
      const minutes = { walk: 24, transit: 11, drive: 5 }[mode];
      return {
        ok: true,
        json: async () => ({ routes: [{ destinationId: 'ChIdestination', durationMinutes: minutes }] }),
      };
    },
  );
  assert.deepEqual(requestedModes.sort(), ['drive', 'transit', 'walk']);
  assert.deepEqual(options, { walking: 24, transit: 11, driving: 5 });
});
