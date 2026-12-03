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
const {
  fetchPlannerSearchPages,
  fetchPlannerSearchQueries,
  plannerSearchRequestBody,
  PLANNER_SEARCH_QUERY_LIMIT,
  PLANNER_SEARCH_TARGET_VENUES,
} = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);
const plannerSource = await readFile(new URL('../components/PandaPlannerSheet.tsx', import.meta.url), 'utf8');
const candidateSource = await readFile(new URL('../utils/planner-candidates.ts', import.meta.url), 'utf8');
const discoverySource = await readFile(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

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

test('current-location results use the verified walking limit instead of a direct-radius cutoff', () => {
  assert.doesNotMatch(plannerSource, /plannerVenueWithinCurrentLocationRadius/);
  assert.doesNotMatch(plannerSource, /PLANNER_CURRENT_LOCATION_RADIUS_METERS/);
  assert.match(plannerSource, /first stop max \$\{PLANNER_MAX_WALK_MINUTES\}-minute verified walk/);
  assert.match(plannerSource, /loadPlannerOriginWalkingRoute\(/);
  assert.match(plannerSource, /plannerWalkWithinLimit\(route\.durationMinutes\)/);
  assert.match(plannerSource, /PLANNER_ORIGIN_ROUTE_CHECK_LIMIT = 16/);
  assert.match(candidateSource, /PLANNER_VERIFIED_CANDIDATE_LIMIT = 40/);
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

test('Planner runs three focused searches and interleaves unique nearby results', async () => {
  assert.equal(PLANNER_SEARCH_QUERY_LIMIT, 3);
  const requests = [];
  const groups = [
    [{ id: 'coffee-a' }, { id: 'coffee-b' }],
    [{ id: 'bar-a' }, { id: 'shared' }],
    [{ id: 'shared' }, { id: 'dinner-a' }],
  ];
  const fetchImpl = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    const queryIndex = requests.length - 1;
    return { ok: true, json: async () => ({ venues: groups[queryIndex], nextPageToken: `ignored-${queryIndex}` }) };
  };
  const controller = new AbortController();
  const result = await fetchPlannerSearchQueries(
    'https://example.test/api/panda-ai',
    ['coffee shops', 'pubs and bars', 'restaurants'].map((query) => plannerSearchRequestBody(
      query,
      '',
      { latitude: 51.46, longitude: -0.16 },
    )),
    controller.signal,
    fetchImpl,
  );
  assert.equal(requests.length, 3);
  assert.deepEqual(requests.map((request) => request.query), ['coffee shops', 'pubs and bars', 'restaurants']);
  assert.ok(requests.every((request) => request.pageToken === undefined));
  assert.deepEqual(result.venues.map((venue) => venue.id), [
    'coffee-a', 'bar-a', 'shared', 'coffee-b', 'dinner-a',
  ]);
});

test('price changes refresh the pool and exact-tier filtering precedes verification', () => {
  assert.match(plannerSource, /remotePrice === price/);
  assert.match(plannerSource, /\[locationQuery, mode, morningOption, open, needsSupplementalSearch/);
  assert.match(
    plannerSource,
    /filterPlannerCandidatesByPrice\(areaCandidates, price\);\s*const verified = await verifyPlannerCandidates\(\s*priceCandidates/s,
  );
});

test('Planner starts with Discovery results and supplements only missing stops', () => {
  assert.match(plannerSource, /plannerCandidateFactsFromDiscovery/);
  assert.match(discoverySource, /openingHours: result\.openingHours/);
  assert.match(plannerSource, /locationQuery \? \[\] : liveVenues/);
  assert.match(plannerSource, /mergePlannerVenueSources\(locationQuery \? \[\] : liveVenues, remoteCandidates\)/);
  assert.match(plannerSource, /Boolean\(locationQuery\) \|\| localPlan\.some\(\(venue\) => !venue\)/);
});

test('Planner shows descending price buttons and migrates the retired four-pound choice', () => {
  assert.match(plannerSource, /const PRICE_OPTIONS = \['£££', '££', '£'\]/);
  assert.match(plannerSource, /if \(value === '££££'\) return '£££'/);
});

test('Morning exposes the automatic On the go and Proper brekkie choices', () => {
  assert.match(plannerSource, /testID=\{`planner-morning-\$\{option\.value\}`\}/);
  assert.match(plannerSource, /setMorningOption\(getDefaultPlannerMorningOption\(\)\)/);
  assert.match(plannerSource, /servesBreakfast: candidate\.servesBreakfast/);
  assert.match(plannerSource, /plannerVenueOpenForSlot\(candidate, mode, stop\.label, morningOption\)/);
});
