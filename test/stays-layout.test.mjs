import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { orderDiscoveryCategories } from '../utils/discovery-category-order.ts';

const categories = [
  { label: 'All' },
  { label: 'Nightlife' },
  { label: 'Stays' },
  { label: 'Bar' },
  { label: 'Retail' },
  { label: 'Pubs' },
];

test('Stays stays beside Retail across discovery dayparts', () => {
  for (const dayPart of ['morning', 'brunch', 'lunch', 'afternoon', 'evening', 'late']) {
    const ordered = orderDiscoveryCategories(categories, dayPart);
    const retailIndex = ordered.findIndex(item => item.label === 'Retail');
    assert.equal(ordered[retailIndex + 1]?.label, 'Stays', dayPart);
  }
});

test('Stays search panel renders below the horizontal category heading', () => {
  const screen = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
  const rowStart = screen.indexOf('<View style={styles.sectionHeader}>');
  const panelWrapper = screen.indexOf('<View style={styles.staysSearchContent}>');
  assert.ok(rowStart >= 0 && panelWrapper > rowStart);
  assert.doesNotMatch(screen.slice(rowStart, panelWrapper), /<StaySearchPanel/);
  assert.match(screen, /staysSearchContent:\s*\{\s*alignSelf: 'stretch',\s*minWidth: 0,\s*width: '100%'/);
  const panel = readFileSync(new URL('../components/StaySearchPanel.tsx', import.meta.url), 'utf8');
  assert.match(panel, /stay-location-input/);
  assert.match(panel, /global: true/);

  const appConfig = readFileSync(new URL('../app.json', import.meta.url), 'utf8');
  assert.match(appConfig, /"versionCode":\s*169/);
});
