import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

test('Menu actions let Panda resolve the official menu URL instead of overriding it with the homepage', () => {
  const detail = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  const openVenuePage = detail.slice(detail.indexOf('const openVenuePage'), detail.indexOf('const openTransitRoute'));
  assert.match(openVenuePage, /pathname: kind === 'menu' \? '\/venue\/\[id\]\/menu' : '\/venue\/\[id\]\/reservation'/);
  assert.match(openVenuePage, /venueData: JSON\.stringify\(venue\)/);
  assert.doesNotMatch(openVenuePage, /pageUrl:/);
  assert.match(detail, /label="View menu"[\s\S]{0,240}openVenuePage\('menu'\)/);
  assert.match(detail, /label="Reserve"[\s\S]{0,240}openVenuePage\('reservation'\)/);
});
