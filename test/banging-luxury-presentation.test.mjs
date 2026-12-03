import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const readSource = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const venueCard = readSource('../components/VenueCard.tsx');
const bangingDrawer = readSource('../components/BangingDrawer.tsx');
const venueDetail = readSource('../app/venue/[id].tsx');
const venuePalette = readSource('../constants/venue-card-design.ts');

test('Banging cards use the warm editorial surface without changing photo controls', () => {
  assert.match(venueCard, /const editorial = presentation === 'banging'/);
  assert.match(venueCard, /editorial\s*\?\s*venueCardPalette\.surface/);
  assert.match(venueCard, /showPagination=\{showPhotoPagination && activitySurface !== 'banging' && !venue\.banging\}/);
  assert.match(venueCard, /prefetchAdjacentPhotos=\{Boolean\(activitySurface\)\}/);
});

test('premium Banging cards retain emerald with champagne edging', () => {
  assert.match(venueCard, /premiumBanging\s*\?\s*colors\.green900/);
  assert.match(venueCard, /borderColor: premiumBanging \? venueCardPalette\.gold/);
  assert.match(venueCard, /backgroundColor: colors\.goldSoft/);
  assert.match(venueCard, /premiumBanging && styles\.premiumBangingBody/);
});

test('premium Banging details alone receive the champagne venue surface', () => {
  assert.match(venueDetail, /const paidPremium = Boolean\(venue\?\.premium && venue\?\.banging\)/);
  assert.match(venueDetail, /const venueSurface = paidPremium \? cardColors\.premiumSurface : cardColors\.surface/);
  assert.match(venueDetail, /const venueDetailsSoft = paidPremium \? cardColors\.goldSoft : cardColors\.soft/);
  assert.match(venueDetail, /paidPremium && styles\.paidPremiumTitle/);
  assert.match(venuePalette, /premiumInk:\s*'#000000'/);
  assert.match(venueDetail, /foreground=\{paidPremium \? cardColors\.premiumInk/);
});

test('Banging section uses the shared Panda palette and editorial heading', () => {
  assert.match(bangingDrawer, /const drawerSurface = venueCardPalette\.surface/);
  assert.match(bangingDrawer, /fontFamily: 'serif'/);
  assert.match(bangingDrawer, /name="fire"[^>]+color=\{colors\.honey\}/);
  assert.match(bangingDrawer, /backgroundColor: colors\.honey/);
});
