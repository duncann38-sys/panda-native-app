import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const discoveryScreen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const mapScreen = readFileSync(new URL('../app/(tabs)/map.tsx', import.meta.url), 'utf8');

test('a new category replaces a cancelled request without polling on a five-second lock', () => {
  const categoryLoader = discoveryScreen.slice(
    discoveryScreen.indexOf('const loadExpandedCategory = useCallback'),
    discoveryScreen.indexOf('const loadMoreFeed = useCallback'),
  );
  assert.match(categoryLoader, /pendingCategorySelection\.current\.request\(selectedCategory\)/);
  assert.doesNotMatch(categoryLoader, /waitedMs|setTimeout\(resolve,\s*100\)/);
  assert.match(categoryLoader, /resumePendingCategoryLoad\(\)/);
  assert.match(discoveryScreen, /pendingCategorySelection\.current\.take\(false\)/);
  assert.match(discoveryScreen, /pendingCategorySelection\.current\.clear\(\)/);
  assert.match(discoveryScreen, /onPressIn=\{\(\) => router\.prefetch\(\{\s*pathname: '\/venue\/\[id\]'/);
});

test('Back from directions restores the originating venue when history is missing', () => {
  const closeDirections = mapScreen.slice(
    mapScreen.indexOf('const closeDirections ='),
    mapScreen.indexOf('const returnFromMap ='),
  );
  assert.match(closeDirections, /if \(directionsReturn === 'back'\)/);
  assert.match(closeDirections, /router\.back\(\)/);
  assert.match(closeDirections, /const returnVenue = directionsVenue \?\? dynamicDirectionsVenue/);
  assert.match(closeDirections, /pathname: '\/venue\/\[id\]'[\s\S]*venueData: JSON\.stringify\(returnVenue\)/);
});
