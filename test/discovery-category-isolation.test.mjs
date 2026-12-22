import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  classifyGooglePlace,
  isolatedDiscoveryCategory,
  isIsolatedDiscoveryVenue,
  matchesDiscoveryCategoryIsolation,
} from '../data/venue-categories.ts';

test('Hotels, lodging, Shops, and Retail appear only in their dedicated categories', () => {
  const hotel = {
    id: 'hotel-1',
    name: 'Central Hotel',
    type: 'Hotel',
    category: 'Stay',
    discoveryCategories: ['Stays', 'Pubs'],
  };
  assert.equal(isolatedDiscoveryCategory(hotel), 'Stays');
  assert.equal(matchesDiscoveryCategoryIsolation(hotel, 'Stays'), true);
  assert.equal(matchesDiscoveryCategoryIsolation(hotel, 'All'), false);
  assert.equal(matchesDiscoveryCategoryIsolation(hotel, 'Pubs'), false);
  assert.equal(isIsolatedDiscoveryVenue(hotel), true);
  assert.deepEqual(classifyGooglePlace({
    name: 'Central Hotel',
    type: 'hotel',
    primaryType: 'hotel',
    types: ['hotel', 'bar', 'restaurant'],
  }).categories, ['Stays']);

  const shop = { name: 'Corner Shop', type: 'Convenience Store', category: 'Shop', discoveryCategories: ['Shops'] };
  const retailer = { name: 'Designer Clothing Store', type: 'Clothing Store', category: 'Shop', discoveryCategories: ['Retail'] };
  assert.equal(matchesDiscoveryCategoryIsolation(shop, 'Shops'), true);
  assert.equal(matchesDiscoveryCategoryIsolation(shop, 'Retail'), false);
  assert.equal(matchesDiscoveryCategoryIsolation(shop, 'All'), false);
  assert.equal(matchesDiscoveryCategoryIsolation(retailer, 'Retail'), true);
  assert.equal(matchesDiscoveryCategoryIsolation(retailer, 'Dinner'), false);
});

test('The Discover feed and Banging list apply the same category isolation', () => {
  const screen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  assert.match(screen, /matchesDiscoveryCategoryIsolation\(venue, category\)/);
  assert.match(screen, /partners\.venues\.filter\(venue => venue\.banging && !isIsolatedDiscoveryVenue\(venue\)\)/);
  assert.match(screen, /bangingSupplement\.filter\(venue => !partners\.tiers\[venue\.id\] && !isIsolatedDiscoveryVenue\(venue\)\)/);
});

test('A restaurant in a hotel remains hospitality unless Google classifies the place as lodging', () => {
  const restaurant = classifyGooglePlace({
    id: 'restaurant-1',
    name: 'Hotel Garden Restaurant',
    type: 'Restaurant',
    primaryType: 'restaurant',
    types: ['restaurant'],
  });
  assert.equal(restaurant.primary, 'Restaurant');
  assert.equal(restaurant.categories.includes('Stays'), false);
});
