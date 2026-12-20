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

test('sharing stays on full venue cards and compact Discovery/Panda Me actions', () => {
  const discovery = readFileSync(new URL('../components/SuggestionRow.tsx', import.meta.url), 'utf8');
  assert.match(discovery, /reserveShareRow/);
  assert.match(discovery, /activitySurface === 'discovery' && onShare/);
  assert.match(discovery, /styles\.compactShareButton/);
  assert.doesNotMatch(discovery, /label="Share"/);

  const fullVenue = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  assert.match(fullVenue, /venue-detail-share/);

  const pandaMeCard = readFileSync(new URL('../components/DiscoverVenueCard.tsx', import.meta.url), 'utf8');
  assert.match(pandaMeCard, /<VenueShareButton\b/);
  assert.match(pandaMeCard, /onShare=\{onShare\}/);

  const pandaMe = readFileSync(new URL('../app/(tabs)/panda-me.tsx', import.meta.url), 'utf8');
  const sharePayload = pandaMe.match(/function toSharedPandaVenue[\s\S]*?\n}\n/)?.[0] || '';
  assert.match(sharePayload, /photoUri:/);
  assert.match(sharePayload, /photoAttribution:/);
  assert.match(pandaMe, /await sharedPandaVenueForMessage\(venue\)/);
  const messageSheet = readFileSync(new URL('../components/PandaMessagesSheet.tsx', import.meta.url), 'utf8');
  assert.match(messageSheet, /const legacyPhotoUri = resolveSharedVenuePhotoUri\(venue\.photoUri\)/);
  assert.match(pandaMe, /shareVenueData/);
  assert.match(pandaMe, /YOUR PEOPLE/);
  assert.match(pandaMe, /Share outside Panda/);

  for (const file of ['../components/VenueCard.tsx', '../components/PandaPlannerSheet.tsx']) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /<VenueShareButton\b/, `${file} should not grow another surface`);
  }
});
