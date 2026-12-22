import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

test('full venue cards group rating and opening status before type and travel details', () => {
  const screen = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  const dealIndex = screen.indexOf('venueDealBadge(venue) ?');
  const groupIndex = screen.indexOf('<View style={styles.chipGroups}>');
  const ratingIndex = screen.indexOf('label={ratingCountLabel}', groupIndex);
  const hoursIndex = screen.indexOf('label={displayedOpenNow', groupIndex);
  const typeIndex = screen.indexOf('label={displayedType}', groupIndex);
  const distanceIndex = screen.indexOf('label={venue.distance}', groupIndex);
  const walkingIndex = screen.indexOf('label={venue.walkingTime}', groupIndex);

  assert.ok(dealIndex >= 0 && groupIndex > dealIndex);
  assert.ok(ratingIndex < hoursIndex);
  assert.ok(hoursIndex < typeIndex);
  assert.ok(typeIndex < distanceIndex);
  assert.ok(distanceIndex < walkingIndex);
  assert.match(screen, /chipGroups:\s*\{\s*gap:\s*7/);
  assert.match(screen, /chipRow:\s*\{\s*alignItems: 'center',\s*flexDirection: 'row',\s*flexWrap: 'wrap'/);
});
