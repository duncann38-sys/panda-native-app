import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { bangingCardCuisineLabel, bangingCardTravelLabel } from '../utils/banging-card-metadata.ts';

const card = readFileSync(new URL('../components/VenueCard.tsx', import.meta.url), 'utf8');

test('Banging cards replace closed and unavailable-travel labels with distance and cuisine', () => {
  const venue = {
    walkingTime: 'Travel not available',
    distance: '1.4 km',
    distanceMeters: 1400,
    bangingTransitMinutes: undefined,
    bangingTransitEstimated: false,
    type: 'Italian Restaurant',
    category: 'Restaurant',
  };

  assert.equal(bangingCardTravelLabel(venue), 'Approx. 1.4 km');
  assert.equal(bangingCardCuisineLabel(venue), 'Italian Restaurant');
  assert.match(card, /activitySurface === 'banging'[\s\S]{0,120}bangingPreviewDetails/);
  assert.match(card, /activitySurface === 'banging'[\s\S]{0,180}bangingCardCuisineLabel\(venue\)/);
  assert.match(card, /activitySurface === 'banging'[\s\S]{0,140}previewRating/);
});

test('estimated fallback distances are labeled as estimates', () => {
  const venue = {
    walkingTime: 'Directions unavailable',
    distance: 'Unavailable',
    distanceMeters: 1720,
    bangingTransitMinutes: undefined,
    bangingTransitEstimated: true,
    type: 'Pub',
    category: 'Pub',
  };

  assert.equal(bangingCardTravelLabel(venue), 'Approx. 1.7 km');
});

test('Banging card metadata never presents the unavailable travel placeholder', () => {
  const venue = {
    walkingTime: 'Travel not available',
    distance: 'Not available',
    distanceMeters: 0,
    bangingTransitMinutes: undefined,
    bangingTransitEstimated: false,
    type: 'Cocktail Bar',
    category: 'Bar',
  };

  assert.equal(bangingCardTravelLabel(venue), '');
  assert.equal(bangingCardCuisineLabel(venue), 'Cocktail Bar');
});

test('Banging cards do not label public-transport time as walking distance', () => {
  const venue = {
    walkingTime: '14 min by public transport',
    distance: '1.2 km',
    distanceMeters: 1200,
    type: 'Italian Restaurant',
    category: 'Restaurant',
  };

  assert.equal(bangingCardTravelLabel(venue), 'Approx. 1.2 km');
});
