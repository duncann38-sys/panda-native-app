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
  getDefaultPlannerMorningOption,
  plannerLiveSearchQueries,
  plannerDistanceMeters,
  plannerLocationQuery,
  plannerShuffleCandidate,
  plannerDiscoveryVenueMatchesArea,
  plannerVenueMatchesArea,
  plannerVenueIsOpen,
  plannerVenueMatchesStop,
  plannerVenueWithinBudget,
  sortPlannerCandidates,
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

test('Morning always searches both stops; lunch and night target their own roles', () => {
  assert.equal(plannerLocationQuery('Current location'), '');
  assert.equal(plannerLocationQuery('Plan my morning in Chelsea'), 'chelsea');
  assert.equal(plannerLocationQuery('Sutton in Ashfield'), 'sutton in ashfield');
  const onTheGo = plannerLiveSearchQueries('morning', 'Chelsea', 'on-the-go');
  const properBreakfast = plannerLiveSearchQueries('morning', 'Chelsea', 'proper-brekkie');
  const lunch = plannerLiveSearchQueries('lunch', 'Chelsea');
  const allPriceCoffee = plannerLiveSearchQueries('morning', 'Chelsea', 'on-the-go', '£');
  const allPriceBreakfast = plannerLiveSearchQueries('morning', 'Chelsea', 'proper-brekkie', '£££');
  const night = plannerLiveSearchQueries('night', 'Chelsea', 'on-the-go', '£££');
  assert.equal(onTheGo.length, 4);
  assert.deepEqual(properBreakfast, onTheGo);
  assert.match(onTheGo.join(' '), /coffee shops.*bakeries.*sit-down breakfast cafes.*brunch restaurants.*in chelsea/i);
  assert.match(lunch.join(' '), /restaurants serving lunch.*pubs, bars and wine bars.*afternoon drinks.*in chelsea/i);
  assert.deepEqual(allPriceCoffee, onTheGo);
  assert.deepEqual(allPriceBreakfast, properBreakfast);
  const allPriceLunch = plannerLiveSearchQueries('lunch', 'Chelsea', 'on-the-go', '£££');
  assert.match(allPriceLunch.join(' '), /restaurants serving lunch.*pubs, bars and wine bars.*afternoon drinks.*cafes and restaurants.*in chelsea/i);
  assert.match(night.join(' '), /restaurants serving dinner.*cocktail bars.*wine bars.*nightclubs.*late bars.*swanky bars.*exclusive bars.*members clubs.*in chelsea/i);
  assert.doesNotMatch(night.join(' '), /open until 3am/i);
});

test('Morning smart default is commuter-friendly on weekday mornings', () => {
  assert.equal(getDefaultPlannerMorningOption(new Date(2026, 11, 7, 9, 59)), 'on-the-go');
  assert.equal(getDefaultPlannerMorningOption(new Date(2026, 11, 7, 10, 0)), 'proper-brekkie');
  assert.equal(getDefaultPlannerMorningOption(new Date(2026, 11, 5, 8, 30)), 'proper-brekkie');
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

test('typed-area Planner fallback uses only matching Discovery venues', () => {
  const mayfair = venue('mayfair', 'Restaurant', 'Restaurant', { fullAddress: 'Brook Street, London W1K 4HR' });
  const soho = venue('soho', 'Restaurant', 'Restaurant', { fullAddress: 'Wardour Street, London W1D 6QJ' });
  const coventGarden = venue('covent-garden', 'Restaurant', 'Restaurant', { fullAddress: 'Covent Garden, London WC2E 8RF' });
  assert.equal(plannerDiscoveryVenueMatchesArea(mayfair, 'Mayfair'), true);
  assert.equal(plannerDiscoveryVenueMatchesArea(soho, 'Mayfair'), false);
  assert.equal(plannerDiscoveryVenueMatchesArea(coventGarden, 'Covent Garden'), true);
  assert.equal(plannerDiscoveryVenueMatchesArea(mayfair, 'Covent Garden'), false);
});

test('separate availability helper identifies closed or unknown venues', () => {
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
  assert.equal(plannerVenueMatchesStop(brunch, 'morning', 'Breakfast', 'on-the-go', { servesBrunch: true }), true);
  assert.equal(plannerVenueMatchesStop(dinner, 'morning', 'Breakfast'), false);
  assert.equal(plannerVenueMatchesStop(dinner, 'lunch', 'Lunch'), true);
  assert.equal(plannerVenueMatchesStop(venue('bar', 'Bar', 'Cocktail Bar'), 'lunch', 'Lunch'), false);
  assert.equal(plannerVenueMatchesStop(coffee, 'lunch', 'Drinks'), false);
  assert.equal(plannerVenueMatchesStop(venue('pub', 'Pub', 'Pub'), 'lunch', 'Drinks'), true);
  assert.equal(plannerVenueMatchesStop(venue('bar', 'Bar', 'Cocktail Bar'), 'lunch', 'Drinks'), true);
  assert.equal(
    plannerVenueMatchesStop(venue('tapas', 'Bar', 'Tapas Restaurant', { discoveryCategories: ['Drinks'] }), 'lunch', 'Drinks'),
    false,
  );
  assert.equal(plannerVenueMatchesStop(venue('lounge', 'Bar', 'Hotel Lounge'), 'lunch', 'Drinks'), true);
});

test('Proper breakfast means a sit-down venue with confirmed breakfast service', () => {
  const cafe = venue('cafe', 'Coffee', 'Cafe');
  const dinnerOnly = venue('dinner-only', 'Restaurant', 'Restaurant');
  assert.equal(plannerVenueMatchesStop(cafe, 'morning', 'Coffee', 'proper-brekkie', { servesBreakfast: true }), true);
  assert.equal(plannerVenueMatchesStop(cafe, 'morning', 'Breakfast', 'proper-brekkie', { servesBrunch: true }), true);
  assert.equal(plannerVenueMatchesStop(cafe, 'morning', 'Breakfast', 'on-the-go', { servesBreakfast: true }), true);
  assert.equal(
    plannerVenueMatchesStop(venue('pret', 'Restaurant', 'Sandwich Shop', { name: 'Pret A Manger' }), 'morning', 'Breakfast', 'on-the-go', { servesBreakfast: true }),
    false,
  );
  assert.equal(
    plannerVenueMatchesStop(venue('bakery', 'Coffee', 'Bakery'), 'morning', 'Breakfast', 'proper-brekkie', { servesBreakfast: true }),
    false,
  );
  assert.equal(plannerVenueMatchesStop(cafe, 'morning', 'Breakfast', 'proper-brekkie', { servesBreakfast: false }), false);
  assert.equal(plannerVenueMatchesStop(cafe, 'morning', 'Breakfast', 'proper-brekkie', { servesBreakfast: true, dineIn: false }), false);
  assert.equal(plannerVenueMatchesStop(dinnerOnly, 'lunch', 'Lunch', 'on-the-go', { servesLunch: false }), false);
  assert.equal(plannerVenueMatchesStop(dinnerOnly, 'night', 'Dinner', 'on-the-go', { servesDinner: false }), false);
});

test('nearest Planner results use live coordinates instead of stale cached distances', () => {
  const origin = { latitude: 51.5074, longitude: -0.1278 };
  const close = { latitude: 51.5186, longitude: -0.1278 };
  const far = { latitude: 51.54, longitude: -0.1278 };
  assert.ok(plannerDistanceMeters(origin, close) < plannerDistanceMeters(origin, far));
});
test('night stops keep dinner, drinks and late-night venues in their own roles', () => {
  const restaurant = venue('restaurant', 'Restaurant', 'Restaurant', { discoveryCategories: ['Dinner'] });
  const cocktailBar = venue('cocktail', 'Bar', 'Cocktail Bar', { discoveryCategories: ['Bar', 'Drinks'] });
  const nightclub = venue('club', 'Bar', 'Nightclub');
  const googleNightclub = venue('google-club', 'Bar', 'night_club', { discoveryCategories: ['Nightlife', 'Bar'] });
  const lateBar = venue('late-bar', 'Bar', 'Swanky Late Bar', { discoveryCategories: ['Nightlife', 'Bar', 'Drinks'] });
  const membersClub = venue('members', 'Bar', "Private Members' Club");
  assert.equal(plannerVenueMatchesStop(restaurant, 'night', 'Dinner'), true);
  assert.equal(plannerVenueMatchesStop(restaurant, 'night', 'Drinks'), false);
  assert.equal(plannerVenueMatchesStop(cocktailBar, 'night', 'Drinks'), true);
  assert.equal(plannerVenueMatchesStop(cocktailBar, 'night', 'Late night'), false);
  assert.equal(plannerVenueMatchesStop(nightclub, 'night', 'Late night'), true);
  assert.equal(plannerVenueMatchesStop(googleNightclub, 'night', 'Late night'), true);
  assert.equal(plannerVenueMatchesStop(lateBar, 'night', 'Late night'), true);
  assert.equal(plannerVenueMatchesStop(membersClub, 'night', 'Late night'), true);
});

test('Planner sorting supports four price levels while legacy budget helpers remain separate', () => {
  const affordable = venue('affordable', 'Restaurant', 'Restaurant', { price: '£' });
  const midrange = venue('midrange', 'Coffee', 'Cafe', { price: '££' });
  const premium = venue('premium', 'Restaurant', 'Restaurant', { price: '£££', rating: '4.5' });
  const luxury = venue('luxury', 'Restaurant', 'Restaurant', { price: '££££', rating: '4.4', distanceMeters: 900 });
  assert.equal(plannerVenueWithinBudget(affordable, '£'), true);
  assert.equal(plannerVenueWithinBudget(midrange, '££'), true);
  assert.equal(plannerVenueWithinBudget(affordable, '££'), true);
  assert.equal(plannerVenueWithinBudget(midrange, '£££'), true);
  assert.equal(plannerVenueWithinBudget(premium, '£££'), true);
  assert.equal(plannerVenueWithinBudget(luxury, '£££'), false);
  assert.equal(plannerVenueWithinBudget(luxury, '££££'), false);
  assert.ok(comparePlannerVenues(luxury, premium) < 0);
  assert.deepEqual(
    sortPlannerCandidates([premium, luxury], 'lunch', 0).map((candidate) => candidate.id),
    ['luxury', 'premium'],
  );
  assert.ok(comparePlannerVenues(
    venue('high-score', 'Restaurant', 'Restaurant', { rating: '4.9', ratingCount: 2000 }),
    venue('low-score', 'Restaurant', 'Restaurant', { rating: '4.5', ratingCount: 25 }),
  ) < 0);
});

test('legacy price helpers are not used to select Planner results', () => {
  const venues = [
    ...Array.from({ length: 35 }, (_, index) => venue(`mid-${index}`, 'Restaurant', 'Restaurant', { price: '££' })),
    ...Array.from({ length: 8 }, (_, index) => venue(`high-${index}`, 'Restaurant', 'Restaurant', { price: '£££' })),
    ...Array.from({ length: 7 }, (_, index) => venue(`very-high-${index}`, 'Restaurant', 'Restaurant', { price: '££££' })),
  ];
  const selected = filterPlannerCandidatesByPrice(venues, '£££');
  assert.equal(selected.length, 43);
  assert.ok(selected.every((candidate) => candidate.price === '££' || candidate.price === '£££'));
});

test('main meal stops prefer premium venues while later stops stay nearest to the previous venue', () => {
  const candidates = [
    venue('cheap', 'Restaurant', 'Restaurant', { price: '£', distanceMeters: 100 }),
    venue('premium', 'Restaurant', 'Restaurant', { price: '£££', distanceMeters: 500 }),
    venue('mid', 'Restaurant', 'Restaurant', { price: '££', distanceMeters: 250 }),
    venue('unpriced', 'Restaurant', 'Restaurant', { price: '', distanceMeters: 50 }),
  ];
  assert.deepEqual(sortPlannerCandidates(candidates, 'lunch', 0).map((item) => item.id), [
    'premium', 'mid', 'cheap', 'unpriced',
  ]);
  assert.deepEqual(sortPlannerCandidates(candidates, 'lunch', 1).map((item) => item.id), [
    'unpriced', 'cheap', 'mid', 'premium',
  ]);
});

test('Shuffle starts with the closest sorted candidate and advances on each tap', () => {
  const candidates = ['nearest', 'next', 'third'];
  assert.equal(plannerShuffleCandidate(candidates, 0), 'nearest');
  assert.equal(plannerShuffleCandidate(candidates, 1), 'next');
  assert.equal(plannerShuffleCandidate(candidates, 3), 'nearest');
  assert.equal(plannerShuffleCandidate([], 0), null);
});
