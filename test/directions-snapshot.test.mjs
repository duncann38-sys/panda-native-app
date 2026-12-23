import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const route = readFileSync(new URL('../app/venue/[id]/directions.tsx', import.meta.url), 'utf8');
const detail = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
const map = readFileSync(new URL('../app/(tabs)/map.tsx', import.meta.url), 'utf8');

test('Directions restores the exact venue snapshot before using the catalogue fallback', () => {
  assert.match(route, /const \{ id, venueData \}/);
  assert.match(route, /JSON\.parse\(snapshot\) as Venue/);
  assert.match(route, /parsed\.id === routeId/);
  assert.match(route, /return getVenue\(routeId\)/);
});

test('Directions Back replaces the screen with the full venue detail snapshot', () => {
  assert.match(route, /router\.replace\(\{\s*pathname: '\/venue\/\[id\]',\s*params: \{ id: venue\.id, venueData: JSON\.stringify\(venue\) \}/);
  assert.match(route, /directionsVenueData: JSON\.stringify\(venue\)/);
});

test('the current detail-to-map flow also restores its full snapshot without an active-list lookup', () => {
  assert.match(detail, /directionsVenueData: JSON\.stringify\(\{\s*\.\.\.venue/);
  assert.match(map, /const returnVenue = directionsVenue \?\? dynamicDirectionsVenue;[\s\S]{0,500}venueData: JSON\.stringify\(returnVenue\)/);
});
