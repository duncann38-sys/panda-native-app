import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-live-search.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { fetchPlannerSearchPages, plannerSearchRequestBody, PLANNER_SEARCH_TARGET_VENUES } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);
const plannerSource = await readFile(new URL('../components/PandaPlannerSheet.tsx', import.meta.url), 'utf8');

test('typed-area requests use the area and never include the phone GPS location', () => {
  assert.deepEqual(
    plannerSearchRequestBody('dinner in Chelsea', 'Chelsea', { latitude: 51.46, longitude: -0.16 }),
    { venuesOnly: true, plannerSearch: true, query: 'dinner in Chelsea', openNow: false, area: 'Chelsea' },
  );
});

test('current-location searches retain their GPS coordinates', () => {
  assert.deepEqual(
    plannerSearchRequestBody('coffee shops', '', { latitude: 51.46, longitude: -0.16 }),
    { venuesOnly: true, plannerSearch: true, query: 'coffee shops', openNow: false, location: { lat: 51.46, lng: -0.16 } },
  );
});

test('current-location venue selection uses the phone distance limit', () => {
  assert.match(plannerSource, /plannerVenueWithinCurrentLocationRadius\(venue, currentLocationCoordinates\)/);
  assert.match(plannerSource, /plannerVenueWithinCurrentLocationRadius\(venue, coordinates\)/);
  assert.match(plannerSource, /within \$\{\(PLANNER_CURRENT_LOCATION_RADIUS_METERS \/ 1000\)\.toFixed\(1\)\} km/);
  assert.match(plannerSource, /loadPlannerOriginWalkingRoute\(/);
  assert.match(plannerSource, /plannerWalkWithinLimit\(route\.durationMinutes\)/);
});

test('Planner loads all three bounded pages and deduplicates Place IDs', async () => {
  assert.equal(PLANNER_SEARCH_TARGET_VENUES, 60);
  const requests = [];
  const pages = [
    { venues: Array.from({ length: 20 }, (_, index) => ({ id: `place-${index}` })), nextPageToken: 'page-2' },
    { venues: [
      ...Array.from({ length: 8 }, (_, index) => ({ id: `place-${index + 12}` })),
      ...Array.from({ length: 12 }, (_, index) => ({ id: `extra-${index}` })),
    ], nextPageToken: 'page-3' },
    { venues: Array.from({ length: 20 }, (_, index) => ({ id: `extra-${index + 12}` })), nextPageToken: 'page-4' },
  ];
  const fetchImpl = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    const page = pages[requests.length - 1];
    return { ok: true, json: async () => page };
  };
  const controller = new AbortController();
  const result = await fetchPlannerSearchPages(
    'https://example.test/api/panda-ai',
    plannerSearchRequestBody('dinner in Chelsea', 'Chelsea', null),
    controller.signal,
    fetchImpl,
  );
  assert.equal(requests.length, 3);
  assert.equal(requests[0].pageToken, undefined);
  assert.equal(requests[1].pageToken, 'page-2');
  assert.equal(requests[2].pageToken, 'page-3');
  assert.equal(result.venues.length, 52);
  assert.equal(new Set(result.venues.map((venue) => venue.id)).size, 52);
});

test('price changes refresh the pool and exact-tier filtering precedes verification', () => {
  assert.match(plannerSource, /remotePrice === price/);
  assert.match(plannerSource, /\[locationQuery, mode, morningOption, open, needsNearbyDetails/);
  assert.match(
    plannerSource,
    /filterPlannerCandidatesByPrice\(areaCandidates, price\);\s*const verified = await verifyPlannerCandidates\(\s*priceCandidates/s,
  );
});

test('Morning exposes the automatic On the go and Proper brekkie choices', () => {
  assert.match(plannerSource, /testID=\{`planner-morning-\$\{option\.value\}`\}/);
  assert.match(plannerSource, /setMorningOption\(getDefaultPlannerMorningOption\(\)\)/);
  assert.match(plannerSource, /servesBreakfast: candidate\.servesBreakfast/);
  assert.match(plannerSource, /plannerVenueOpenForSlot\(candidate, mode, stop\.label, morningOption\)/);
});
