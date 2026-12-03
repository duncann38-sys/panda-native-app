import assert from 'node:assert/strict';
import {
  comparePlannerVenues,
  plannerPriceLevel,
  plannerVenueIsOpen,
  plannerVenueMatchesStop,
  plannerVenueWithinBudget,
} from '../utils/planner-rules';
import { bangingClock, rotateBanging } from '../utils/banging-rotation';
import type { Venue } from '../data/venues';

const fixture = (id: string, category: Venue['category'], price = '£££', extra: Partial<Venue> = {}): Venue => ({
  id, name: id, category, type: category, feature: category, neighborhood: 'Chelsea',
  distance: '1 km', distanceMeters: 1000, walkingTime: '12 min', rating: '4.5',
  ratingCount: 100, price, latitude: 51.49, longitude: -0.14, description: category,
  hours: '12:00–23:00', fullAddress: 'Chelsea, London', openNow: true,
  website: 'https://example.com', mapsUri: 'https://www.google.com/maps', phone: '', banging: false, premium: false,
  promoted: false, photoAttributions: [], luxurySource: 'https://guide.michelin.com',
  bangingTransitMinutes: 45, bangingVerifiedAt: Date.now(),
  ...extra,
});
const coffee = fixture('coffee', 'Coffee', '££');
const brunch = fixture('brunch', 'Restaurant', '££', { type: 'Brunch Restaurant', discoveryCategories: ['Brunch'] });
const dinner = fixture('dinner', 'Restaurant', '££', { type: 'Italian Restaurant', discoveryCategories: ['Dinner'] });
const cocktail = fixture('cocktail', 'Bar', '££', { type: 'Cocktail Bar', discoveryCategories: ['Bar', 'Drinks'] });
assert.equal(plannerVenueIsOpen(coffee), true);
assert.equal(plannerVenueIsOpen(fixture('closed-coffee', 'Coffee', '££', { type: 'Coffee Shop', openNow: false })), false);
assert.equal(plannerVenueMatchesStop(coffee, 'morning', 'Coffee'), true);
assert.equal(plannerVenueMatchesStop(coffee, 'morning', 'Breakfast'), false);
assert.equal(plannerVenueMatchesStop(brunch, 'morning', 'Breakfast'), true);
assert.equal(plannerVenueMatchesStop(dinner, 'morning', 'Breakfast'), false);
assert.equal(plannerVenueMatchesStop(dinner, 'lunch', 'Lunch'), true);
assert.equal(plannerVenueMatchesStop(dinner, 'night', 'Dinner'), true);
assert.equal(plannerVenueMatchesStop(cocktail, 'night', 'Drinks'), true);
assert.equal(plannerVenueMatchesStop(cocktail, 'night', 'Late night'), true);
assert.equal(plannerPriceLevel('££'), 2);
assert.equal(plannerVenueWithinBudget(fixture('upscale', 'Restaurant', '£££'), '£££'), true);
assert.equal(plannerVenueWithinBudget(fixture('too-expensive', 'Restaurant', '££££'), '£££'), false);
assert.ok(comparePlannerVenues(
  fixture('upscale', 'Restaurant', 'Restaurant', { price: '££££' }),
  fixture('casual', 'Restaurant', 'Restaurant', { price: '££' }),
) < 0);
const pool = Array.from({ length: 50 }, (_, index) => fixture(`organic-${index}`, 'Restaurant', '£££', { banging: true }));
const paid = Array.from({ length: 10 }, (_, index) => fixture(`paid-${index}`, 'Pub', '££', { banging: true, premium: true, promoted: true }));
const discovery = fixture('discovery', 'Restaurant', '£££', { promoted: true });
const deck = (venues: Venue[], time: Date) => rotateBanging(venues.map(venue => ({
  ...venue, bangingVerifiedAt: time.getTime(),
})), time);
const first = deck([...pool, ...paid, discovery], new Date('2026-10-10T00:00:00Z'));
assert.equal(first.length, 50);
assert.equal(first.filter(venue => venue.premium).length, 10);
first.forEach((venue, index) => assert.equal(venue.premium, (index + 1) % 5 === 0));
assert.equal(new Set(first.filter(venue => !venue.premium).map(venue => venue.id)).size, 40);
const twoPaid = deck([...pool, ...paid.slice(0, 2)], new Date('2026-10-10T00:00:00Z'));
assert.equal(twoPaid.length, 50);
twoPaid.forEach((venue, index) => assert.equal(venue.premium, (index + 1) % 5 === 0));
const routeMissingDeck = deck([
  ...pool,
  ...paid.map(venue => ({ ...venue, bangingTransitMinutes: undefined, bangingVerifiedAt: undefined })),
], new Date('2026-10-10T00:00:00Z'));
routeMissingDeck.forEach((venue, index) => assert.equal(venue.premium, (index + 1) % 5 === 0));
assert.equal(deck([...pool, ...paid.map(venue => ({ ...venue, bangingTransitMinutes: 121 }))],
  new Date('2026-10-10T00:00:00Z')) .filter(venue => venue.premium).length, 10);
assert.equal(deck([fixture('ordinary expensive', 'Restaurant', '££££', { luxurySource: '' })],
  new Date('2026-10-10T00:00:00Z')).length, 0);
assert.equal(rotateBanging(pool.map(venue => ({ ...venue, bangingVerifiedAt: 0 }))).length, 0);
assert.equal(first.some(venue => venue.id === 'discovery'), false);
const orders = new Set(Array.from({ length: 6 }, (_, slot) =>
  deck([...pool, ...paid], new Date(`2026-10-10T${String(slot * 4).padStart(2, '0')}:00:00Z`)).map(venue => venue.id).join(',')));
assert.equal(orders.size, 6);
const tomorrow = deck([...pool, ...paid], new Date('2026-10-11T00:00:00Z'));
assert.notDeepEqual(first.filter(venue => !venue.premium).map(venue => venue.id).sort(),
  tomorrow.filter(venue => !venue.premium).map(venue => venue.id).sort());
assert.equal(bangingClock(new Date('2026-10-10T23:30:00Z')).day, '2026-10-11');
const small = pool.slice(0, 3);
const smallOrders = Array.from({ length: 6 }, (_, slot) =>
  deck(small, new Date(`2026-10-10T${String(slot * 4).padStart(2, '0')}:00:00Z`))
    .map(venue => venue.id).join(','));
assert.equal(smallOrders.filter((value, i) => i && value !== smallOrders[i - 1]).length, 5);
assert.notDeepEqual(
  deck(small, new Date('2026-10-10T00:00:00Z')).map(v => v.id).sort(),
  deck(small, new Date('2026-10-11T00:00:00Z')).map(v => v.id).sort());
console.log('Planner stop matching and Banging rotation checks passed.');
