import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');

test('Retail is commercial fashion/shoes focused and everyday food shops + bakeries remain under Shops', () => {
  const queries = read('../utils/live-discovery-search.ts');
  const categories = read('../data/venue-categories.ts');
  const retailQuery = queries.match(/Retail:\s*'([^']+)'/)?.[1] ?? '';
  const shopsQuery = queries.match(/Shops:\s*'([^']+)'/)?.[1] ?? '';
  assert.match(retailQuery, /fashion.*clothes.*shoes/);
  assert.doesNotMatch(retailQuery, /supermarkets|off licences|grocery stores|Zara/);
  assert.match(shopsQuery, /off licence.*liquor store.*convenience store/);
  assert.match(queries, /Costcutter SPAR One Stop Best-one Budgens/);
  assert.match(queries, /petrol station shop/);
  assert.match(queries, /'bakery'/);
  assert.match(categories, /FASHION_RETAIL_TYPES/);
  assert.match(categories, /SHOP_TEXT_SIGNAL/);
});

test('shop cards show only Shop and Directions and open the retailer inside Panda', () => {
  const card = read('../components/NonHospitalityCard.tsx');
  const actions = read('../utils/non-hospitality-actions.ts');
  const browser = read('../components/VenueBrowserScreen.tsx');
  const route = read('../app/venue/[id]/shop.tsx');
  const layout = read('../app/_layout.tsx');

  assert.match(card, /action\.kind === 'directions' \|\| action\.kind === 'website'/);
  assert.match(card, /maxDimension=\{400\}/);
  assert.match(card, /photoVisibilitySurface=\{activitySurface === 'discovery' \? 'discovery' : undefined\}/);
  assert.match(actions, /const websiteLabel = category === 'Shop' \? 'Shop' : 'Website'/);
  assert.match(actions, /category === 'Shop' \? \[\] : \[\{ kind: 'transit'/);
  assert.match(actions, /return actions;\s*\n\}/);
  assert.match(actions, /pathname: '\/venue\/\[id\]\/shop'/);
  assert.match(route, /VenueBrowserScreen kind="shop"/);
  assert.match(layout, /name="venue\/\[id\]\/shop"/);
  assert.match(browser, /source=\{\{ uri: pageUrl \}\}/);
  assert.match(browser, /links\?\.website \|\| safeVenueUrl\(venue\?\.website\)/);
  assert.match(browser, /mobile view/);
});
