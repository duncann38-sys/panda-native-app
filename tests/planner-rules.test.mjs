import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-rules.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const {
  comparePlannerVenues,
  filterPlannerCandidatesByPrice,
  plannerLiveSearchQuery,
  plannerLocationQuery,
  plannerVenueMatchesArea,
  plannerVenueIsOpen,
  plannerVenueMatchesStop,
  plannerVenueWithinBudget,
  plannerVenueWithinCurrentLocationRadius,
} = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

const venue = (id, category, type, extra = {}) => ({
  id,
  name: id,
  category,
  type,
  feature: type,
  discoveryCategories: [],
  rating: '4.6',
  ratingCount: 300,
  price: '££',
  distanceMeters: 600,
  openNow: true,
  ...extra,
});

test('typed areas stay in the live query and mode wording matches the plan', () => {
  assert.equal(plannerLocationQuery('Current location'), '');
  assert.equal(plannerLocationQuery('Plan my morning in Chelsea'), 'chelsea');
  assert.equal(plannerLocationQuery('Sutton in Ashfield'), 'sutton in ashfield');
  assert.match(plannerLiveSearchQuery('morning', 'Chelsea'), /coffee shops.*breakfast.*in chelsea/i);
  assert.match(plannerLiveSearchQuery('lunch', 'Chelsea'), /lunch restaurants.*pubs.*bars.*in chelsea/i);
  assert.match(plannerLiveSearchQuery('night', 'Chelsea'), /dinner restaurants.*cocktail bars.*in chelsea/i);
});

test('typed Planner searches cannot mix Chelsea, Battersea and Mayfair venues', () => {
  const chelsea = venue('chelsea', 'Restaurant', 'Restaurant', { fullAddress: 'Duke of York Square, London SW3 4LY' });
  const battersea = venue('battersea', 'Restaurant', 'Restaurant', { fullAddress: 'Nine Elms, London SW11 7BD' });
  const mayfair = venue('mayfair', 'Restaurant', 'Restaurant', { fullAddress: 'Brook Street, London W1K 4HR' });
  assert.equal(plannerVenueMatchesArea(chelsea, 'Chelsea'), true);
  assert.equal(plannerVenueMatchesArea(battersea, 'Chelsea'), false);
  assert.equal(plannerVenueMatchesArea(mayfair, 'Mayfair'), true);
  assert.equal(plannerVenueMatchesArea(chelsea, 'Mayfair'), false);
});

test('Planner rejects closed and unverified venues', () => {
  assert.equal(plannerVenueIsOpen(venue('open', 'Restaurant', 'Restaurant')), true);
  assert.equal(plannerVenueIsOpen(venue('closed', 'Restaurant', 'Restaurant', { openNow: false })), false);
  assert.equal(plannerVenueIsOpen(venue('unknown', 'Restaurant', 'Restaurant', { openNow: undefined })), false);
});

test('morning and lunch stops only accept their intended categories', () => {
  const coffee = venue('coffee', 'Coffee', 'Coffee Shop', { discoveryCategories: ['Coffee'] });
  const brunch = venue('brunch', 'Restaurant', 'Brunch Restaurant', { discoveryCategories: ['Brunch'] });
  const dinner = venue('dinner', 'Restaurant', 'Italian Restaurant', { discoveryCategories: ['Dinner'] });
  assert.equal(plannerVenueMatchesStop(coffee, 'morning', 'Coffee'), true);
  assert.equal(plannerVenueMatchesStop(coffee, 'morning', 'Breakfast'), false);
  assert.equal(plannerVenueMatchesStop(brunch, 'morning', 'Breakfast'), true);
  assert.equal(plannerVenueMatchesStop(dinner, 'morning', 'Breakfast'), false);
  assert.equal(plannerVenueMatchesStop(dinner, 'lunch', 'Lunch'), true);
  assert.equal(plannerVenueMatchesStop(venue('bar', 'Bar', 'Cocktail Bar'), 'lunch', 'Lunch'), false);
  assert.equal(plannerVenueMatchesStop(coffee, 'lunch', 'Drinks'), false);
  assert.equal(plannerVenueMatchesStop(venue('pub', 'Pub', 'Pub'), 'lunch', 'Drinks'), true);
  assert.equal(plannerVenueMatchesStop(venue('bar', 'Bar', 'Cocktail Bar'), 'lunch', 'Drinks'), true);
});

test('night stops keep dinner, drinks and late-night venues in their own roles', () => {
  const restaurant = venue('restaurant', 'Restaurant', 'Restaurant', { discoveryCategories: ['Dinner'] });
  const cocktailBar = venue('cocktail', 'Bar', 'Cocktail Bar', { discoveryCategories: ['Bar', 'Drinks'] });
  assert.equal(plannerVenueMatchesStop(restaurant, 'night', 'Dinner'), true);
  assert.equal(plannerVenueMatchesStop(restaurant, 'night', 'Drinks'), false);
  assert.equal(plannerVenueMatchesStop(cocktailBar, 'night', 'Drinks'), true);
  assert.equal(plannerVenueMatchesStop(cocktailBar, 'night', 'Late night'), true);
});

test('higher price tiers rank first, then rating and distance', () => {
  const budget = venue('budget', 'Restaurant', 'Restaurant', { price: '£££', rating: '4.5' });
  const midrange = venue('midrange', 'Coffee', 'Cafe', { price: '££' });
  const luxury = venue('luxury', 'Restaurant', 'Restaurant', { price: '££££', rating: '4.4', distanceMeters: 900 });
  assert.equal(plannerVenueWithinBudget(budget, '£££'), true);
  assert.equal(plannerVenueWithinBudget(luxury, '£££'), false);
  assert.equal(plannerVenueWithinBudget(luxury, '££££'), true);
  assert.equal(plannerVenueWithinBudget(midrange, '££££'), false);
  assert.ok(comparePlannerVenues(luxury, budget) < 0);
  assert.ok(comparePlannerVenues(
    venue('high-score', 'Restaurant', 'Restaurant', { rating: '4.9', ratingCount: 2000 }),
    venue('low-score', 'Restaurant', 'Restaurant', { rating: '4.5', ratingCount: 25 }),
  ) < 0);
});

test('exact price tiers are selected before the verified-candidate limit', () => {
  const venues = [
    ...Array.from({ length: 35 }, (_, index) => venue(`mid-${index}`, 'Restaurant', 'Restaurant', { price: '££' })),
    ...Array.from({ length: 8 }, (_, index) => venue(`high-${index}`, 'Restaurant', 'Restaurant', { price: '£££' })),
  ];
  const selected = filterPlannerCandidatesByPrice(venues, '£££');
  assert.equal(selected.length, 8);
  assert.ok(selected.every((candidate) => candidate.price === '£££'));
});

test('current-location Planner results stay within 2.5 km of the phone', () => {
  const origin = { latitude: 51.5074, longitude: -0.1278 };
  assert.equal(
    plannerVenueWithinCurrentLocationRadius(
      { latitude: 51.5186, longitude: -0.1278 },
      origin,
    ),
    true,
  );
  assert.equal(
    plannerVenueWithinCurrentLocationRadius(
      { latitude: 51.54, longitude: -0.1278 },
      origin,
    ),
    false,
  );
  assert.equal(plannerVenueWithinCurrentLocationRadius({ latitude: 51.5186, longitude: -0.1278 }), false);
});
