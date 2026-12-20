import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-location-search.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { createPlannerLocationSessionToken, parsePlannerLocationSelection, parsePlannerLocationSuggestions, plannerLocationRequestUrl } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

test('Planner location autocomplete includes exact current-location bias', () => {
  const url = new URL(plannerLocationRequestUrl('https://panda.example/', {
    input: 'Battersea Power Station',
    sessionToken: 'planner-session-123',
    coordinates: { latitude: 51.48, longitude: -0.14 },
  }));
  assert.equal(url.pathname, '/api/partner/planner-location');
  assert.equal(url.searchParams.get('input'), 'Battersea Power Station');
  assert.equal(url.searchParams.get('sessionToken'), 'planner-session-123');
  assert.equal(url.searchParams.get('latitude'), '51.48');
  assert.equal(url.searchParams.get('longitude'), '-0.14');
});

test('Planner place details requests include only valid location identifiers', () => {
  const url = new URL(plannerLocationRequestUrl('https://panda.example', {
    placeId: 'ChIJpowerstation',
    sessionToken: 'planner-session-123',
    coordinates: { latitude: 100, longitude: 0 },
  }));
  assert.equal(url.searchParams.get('placeId'), 'ChIJpowerstation');
  assert.equal(url.searchParams.has('latitude'), false);
});

test('typed Planner areas have an explicit geocoding request mode', () => {
  const url = new URL(plannerLocationRequestUrl('https://panda.example', {
    input: 'Mayfair',
    geocode: true,
    global: true,
  }));
  assert.equal(url.searchParams.get('input'), 'Mayfair');
  assert.equal(url.searchParams.get('geocode'), '1');
  assert.equal(url.searchParams.get('global'), '1');
});

test('Planner location responses are validated before entering search state', () => {
  assert.deepEqual(parsePlannerLocationSuggestions({
    suggestions: [{ placeId: 'ChIJpowerstation', description: 'Battersea Power Station', primaryText: 'Battersea Power Station', secondaryText: 'London' }],
  }), [{
    placeId: 'ChIJpowerstation',
    description: 'Battersea Power Station',
    primaryText: 'Battersea Power Station',
    secondaryText: 'London',
  }]);
  assert.equal(parsePlannerLocationSelection({
    location: { placeId: 'ChIJpowerstation', name: 'Battersea Power Station', address: 'London SW11', latitude: 51.48, longitude: -0.14 },
  })?.longitude, -0.14);
  assert.equal(parsePlannerLocationSelection({
    location: { placeId: 'ChIJnycplace', name: 'New York', address: 'New York, NY, USA', latitude: 40.71, longitude: -74.0, countryCode: 'US' },
  })?.countryCode, 'US');
  assert.equal(parsePlannerLocationSelection({ location: { latitude: 200 } }), null);
});

test('Planner location session tokens are bounded and session-scoped', () => {
  const token = createPlannerLocationSessionToken(1_800_000_000_000, 0.25);
  assert.match(token, /^planner-[a-z0-9]+-[a-z0-9]+$/);
});
