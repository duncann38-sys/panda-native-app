import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-live-search.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { fetchPlannerSearchPages, plannerSearchRequestBody } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

test('typed-area requests use the area and never include the phone GPS location', () => {
  assert.deepEqual(
    plannerSearchRequestBody('dinner in Chelsea', 'Chelsea', { latitude: 51.46, longitude: -0.16 }),
    { venuesOnly: true, plannerSearch: true, query: 'dinner in Chelsea', openNow: true, area: 'Chelsea' },
  );
});

test('current-location searches retain their GPS coordinates', () => {
  assert.deepEqual(
    plannerSearchRequestBody('coffee shops', '', { latitude: 51.46, longitude: -0.16 }),
    { venuesOnly: true, plannerSearch: true, query: 'coffee shops', openNow: true, location: { lat: 51.46, lng: -0.16 } },
  );
});

test('Planner loads a bounded number of pages and deduplicates Place IDs', async () => {
  const requests = [];
  const pages = [
    { venues: Array.from({ length: 20 }, (_, index) => ({ id: `place-${index}` })), nextPageToken: 'page-2' },
    { venues: [
      ...Array.from({ length: 8 }, (_, index) => ({ id: `place-${index + 12}` })),
      ...Array.from({ length: 12 }, (_, index) => ({ id: `extra-${index}` })),
    ], nextPageToken: 'page-3' },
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
  assert.equal(requests.length, 2);
  assert.equal(requests[0].pageToken, undefined);
  assert.equal(requests[1].pageToken, 'page-2');
  assert.equal(result.venues.length, 32);
  assert.equal(new Set(result.venues.map((venue) => venue.id)).size, 32);
});
