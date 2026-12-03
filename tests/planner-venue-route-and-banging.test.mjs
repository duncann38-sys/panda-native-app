import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = async (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
const planner = await source('app/(tabs)/index.tsx');
const venueDetail = await source('app/venue/[id].tsx');
const drawer = await source('components/BangingDrawer.tsx');
const card = await source('components/VenueCard.tsx');

test('Planner opens the exact tapped venue, even when it is not already in the plan', () => {
  const start = planner.indexOf('onOpenVenue={(venue, context)');
  const end = planner.indexOf('openRequest=', start);
  assert.ok(start >= 0 && end > start, 'planner venue route handler exists');
  const handler = planner.slice(start, end);
  assert.match(handler, /venueData:\s*JSON\.stringify\(venue\)/);
  assert.match(handler, /plannerVenues:\s*JSON\.stringify\(context\.plan\)/);
});

test('Planner venue taps use the shared full card and its close action restores the same plan', () => {
  assert.doesNotMatch(venueDetail, /if\s*\(plannerOpen\)\s*\{\s*const plannerBackgroundVenues/);
  assert.match(venueDetail, /if\s*\(plannerOpen\)\s*\{\s*backToPlanner\(\)/);
  assert.match(venueDetail, /accessibilityLabel=\{plannerOpen \? 'Back to the same Panda Planner'/);
  assert.match(venueDetail, /VenueGallery/);
  assert.match(venueDetail, /paidPremium \? cardColors\.premiumSurface/);
  assert.match(venueDetail, /plannerIds:\s*plannerIds \|\| ''/);
  assert.match(venueDetail, /plannerVenues:\s*String\(plannerVenueData \|\| ''\)/);
});

test('Banging keeps the APK 90 header and reserves the compact preview photo height', () => {
  assert.match(drawer, /fontSize: 22,\s*lineHeight: 26/);
  assert.match(drawer, /fontSize: 18,\s*lineHeight: 22/);
  assert.match(card, /height=\{compactPreview \? VENUE_PREVIEW_PHOTO_HEIGHT/);
  assert.match(card, /previewCard:\s*\{\s*height:\s*VENUE_PREVIEW_CARD_HEIGHT/);
  assert.match(card, /LinearGradient/);
  assert.match(card, /styles\.editorialShade/);
});
