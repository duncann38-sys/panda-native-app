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

test('Planner derives service facts from Discovery without opening-hour eligibility', () => {
  const venue = baseVenue();
  const morningFacts = plannerCandidateFactsFromDiscovery(venue);
  assert.equal(morningFacts.servesBreakfast, true);
  assert.equal(morningFacts.servesBrunch, true);
  assert.equal(Object.hasOwn(morningFacts, 'openByStop'), false);
  const lunchFacts = plannerCandidateFactsFromDiscovery(venue);
  assert.equal(lunchFacts.servesLunch, true);
});

test('malformed Discovery category data does not crash Planner facts', () => {
  const facts = plannerCandidateFactsFromDiscovery(baseVenue({ discoveryCategories: null }));
  assert.equal(facts.servesBrunch, true);
  assert.equal(Object.hasOwn(facts, 'openByStop'), false);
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
