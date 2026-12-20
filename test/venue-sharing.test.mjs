import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildVenueShareContent } from '../utils/venue-sharing.ts';

test('venue share content includes its address, rating, and map destination', () => {
  const content = buildVenueShareContent({
    name: 'Nine Elms Tavern',
    fullAddress: '51 Nine Elms Ln, London SW8 5BH',
    rating: '4.6',
    mapsUri: 'https://maps.google.com/?q=nine-elms',
  });

  assert.equal(content.title, 'Nine Elms Tavern');
  assert.match(content.message, /Nine Elms Tavern/);
  assert.match(content.message, /51 Nine Elms Ln, London SW8 5BH/);
  assert.match(content.message, /Panda rating: 4\.6\/5/);
  assert.match(content.message, /https:\/\/maps\.google\.com\/\?q=nine-elms/);
});

test('venue share content creates a safe map search when no map URL exists', () => {
  const content = buildVenueShareContent({
    name: 'The Crown',
    fullAddress: '12 High Street',
    rating: '',
    mapsUri: '',
  });

  assert.match(content.message, /https:\/\/www\.google\.com\/maps\/search/);
  assert.match(content.message, /The%20Crown%2012%20High%20Street/);
  assert.doesNotMatch(content.message, /Panda rating:/);
});

test('all restaurant card surfaces expose the shared native action', () => {
  const cardFiles = [
    '../components/SuggestionRow.tsx',
    '../components/VenueCard.tsx',
    '../components/DiscoverVenueCard.tsx',
    '../components/PandaPlannerSheet.tsx',
  ];

  for (const file of cardFiles) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.match(source, /<VenueShareButton\b/, `${file} should render the share action`);
  }
});
