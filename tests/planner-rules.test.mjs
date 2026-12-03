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
  plannerLiveSearchQuery,
  plannerLocationQuery,
  plannerVenueIsOpen,
  plannerVenueMatchesStop,
  plannerVenueWithinBudget,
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
  assert.match(plannerLiveSearchQuery('morning', 'Chelsea'), /coffee shops.*breakfast.*in chelsea/i);
  assert.match(plannerLiveSearchQuery('lunch', 'Chelsea'), /lunch restaurants.*in chelsea/i);
  assert.match(plannerLiveSearchQuery('night', 'Chelsea'), /dinner restaurants.*cocktail bars.*in chelsea/i);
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
  const luxury = venue('luxury', 'Restaurant', 'Restaurant', { price: '££££', rating: '4.4', distanceMeters: 900 });
  assert.equal(plannerVenueWithinBudget(budget, '£££'), true);
  assert.equal(plannerVenueWithinBudget(luxury, '£££'), false);
  assert.equal(plannerVenueWithinBudget(luxury, '££££'), true);
  assert.ok(comparePlannerVenues(luxury, budget) < 0);
  assert.ok(comparePlannerVenues(
    venue('high-score', 'Restaurant', 'Restaurant', { rating: '4.9', ratingCount: 2000 }),
    venue('low-score', 'Restaurant', 'Restaurant', { rating: '4.5', ratingCount: 25 }),
  ) < 0);
});
