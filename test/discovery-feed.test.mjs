import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasUsableSearchPageIdentity,
  mergeLimitedSearchResults,
  selectLivePageVenues,
  tagSearchResultForCategory,
} from '../utils/discovery-feed.ts';
import { readFileSync } from 'node:fs';

test('valid Google results remain eligible when Google returns no photo metadata', () => {
  assert.equal(hasUsableSearchPageIdentity({
    id: 'ChIJ1234567890',
    name: 'Example Restaurant',
    lat: 51.5,
    lng: -0.12,
  }), true);
});

test('invalid and non-Google records are excluded from live discovery pages', () => {
  assert.equal(hasUsableSearchPageIdentity({ id: 'osm:123', name: 'OSM place', lat: 51.5, lng: -0.12 }), false);
  assert.equal(hasUsableSearchPageIdentity({ id: 'ChIJ1234567890', name: 'No coordinates' }), false);
  assert.equal(hasUsableSearchPageIdentity({ id: 'ChIJ1234567890', name: '', lat: 51.5, lng: -0.12 }), false);
});

test('saved All results never leak into a category without a live page', () => {
  const venues = [{ id: 'saved-1' }, { id: 'saved-2' }];
  assert.deepEqual(selectLivePageVenues('All', undefined, venues), venues);
  assert.deepEqual(selectLivePageVenues('Turkish', undefined, venues), []);
  assert.deepEqual(selectLivePageVenues('Turkish', new Set(['saved-2']), venues), [venues[1]]);

  const screen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const eligibility = screen.slice(
    screen.indexOf('function eligibleSearchPageVenues'),
    screen.indexOf('function mergeIndexedVenuePages'),
  );
  assert.match(eligibility, /hasUsableSearchPageIdentity\(result\)/);
  assert.doesNotMatch(eligibility, /photoName|photoCount/);
});

test('selected Google category matches retain classifier tags and category result IDs', () => {
  const tagged = tagSearchResultForCategory(
    { id: 'pub-1', discoveryCategories: ['British'] },
    'Pubs',
  );
  assert.deepEqual(tagged.discoveryCategories, ['British', 'Pubs']);

  const ids = new Set();
  const merged = mergeLimitedSearchResults(
    [],
    [
      { id: 'nearest', distanceMeters: 100 },
      { id: 'middle', distanceMeters: 200 },
      { id: 'far', distanceMeters: 300 },
    ],
    ids,
    2,
  );
  assert.deepEqual(merged.map(venue => venue.id), ['nearest', 'middle']);
  assert.deepEqual([...ids], ['nearest', 'middle']);
});
