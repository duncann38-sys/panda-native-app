import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-discovery-pool.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { mergePlannerVenueSources, plannerCandidateFactsFromDiscovery } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);
const monday = new Date(Date.UTC(2026, 11, 7, 10, 0));

const baseVenue = (extra = {}) => ({
  id: 'ChIvenue123',
  name: 'Discovery cafe',
  neighborhood: 'Battersea',
  category: 'Restaurant',
  type: 'Brunch Restaurant',
  distance: '400 m',
  walkingTime: '5 min walk',
  rating: '4.7',
  ratingCount: 350,
  price: '£££',
  distanceMeters: 400,
  description: 'A local cafe',
  hours: 'Open now',
  openingHours: ['Monday: 8:00 AM – 4:00 PM'],
  feature: 'Brunch Restaurant',
  fullAddress: 'Battersea, London',
  openNow: true,
  website: '',
  mapsUri: '',
  phone: '',
  premium: false,
  banging: false,
  promoted: false,
  discoveryCategories: ['Breakfast', 'Brunch', 'Lunch'],
  ...extra,
});

test('Planner derives stop and opening facts from live Discovery results', () => {
  const venue = baseVenue();
  const morningFacts = plannerCandidateFactsFromDiscovery(
    venue,
    'morning',
    ['Coffee', 'Breakfast'],
    'proper-brekkie',
  );
  assert.equal(morningFacts.servesBreakfast, true);
  assert.equal(morningFacts.servesBrunch, true);
  assert.equal(morningFacts.openByStop.Coffee, true);
  assert.equal(morningFacts.openByStop.Breakfast, true);

  const lunchFacts = plannerCandidateFactsFromDiscovery(venue, 'lunch', ['Lunch', 'Drinks'], 'on-the-go', monday);
  assert.equal(lunchFacts.servesLunch, true);
  assert.equal(lunchFacts.openByStop.Lunch, true);
  assert.equal(lunchFacts.openByStop.Drinks, true);
});

test('cached Discovery hours are not treated as current Planner verification', () => {
  const facts = plannerCandidateFactsFromDiscovery(
    baseVenue({ cached: true }),
    'lunch',
    ['Lunch', 'Drinks'],
    'on-the-go',
  );
  assert.equal(facts.openByStop.Lunch, false);
  assert.equal(facts.openByStop.Drinks, false);
});

test('supplemental Planner data enriches Discovery without duplicating venue IDs', () => {
  const discovery = baseVenue();
  const supplemented = baseVenue({
    name: 'Verified brunch cafe',
    discoveryCategories: ['Breakfast', 'Cocktails'],
    openingHours: ['Monday: 8:00 AM – 8:00 PM'],
  });
  const merged = mergePlannerVenueSources(
    [discovery],
    [supplemented, baseVenue({ id: 'ChIvenue456', name: 'Second cafe' })],
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].name, 'Verified brunch cafe');
  assert.deepEqual(merged[0].discoveryCategories, ['Breakfast', 'Brunch', 'Lunch', 'Cocktails']);
  assert.deepEqual(merged[0].openingHours, ['Monday: 8:00 AM – 8:00 PM']);
});
