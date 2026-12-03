import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-uber-link.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { buildPlannerUberLink } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);
const plannerComponent = await readFile(
  new URL('../components/PandaPlannerSheet.tsx', import.meta.url),
  'utf8',
);

test('Uber route uses the current location and first Planner venue coordinates', () => {
  const link = buildPlannerUberLink(
    { name: 'First stop', fullAddress: '10 Example Street, London', latitude: 51.501, longitude: -0.141 },
    { latitude: 51.492, longitude: -0.157 },
  );
  const url = new URL(link);

  assert.equal(url.origin, 'https://m.uber.com');
  assert.equal(url.pathname, '/ul/');
  assert.equal(url.searchParams.get('action'), 'setPickup');
  assert.equal(url.searchParams.get('pickup[latitude]'), '51.492');
  assert.equal(url.searchParams.get('pickup[longitude]'), '-0.157');
  assert.equal(url.searchParams.get('dropoff[latitude]'), '51.501');
  assert.equal(url.searchParams.get('dropoff[longitude]'), '-0.141');
  assert.equal(url.searchParams.get('dropoff[nickname]'), 'First stop');
});

test('Uber route falls back to the venue address and leaves pickup to Uber', () => {
  const link = buildPlannerUberLink({ name: 'First stop', fullAddress: '10 Example Street, London' });
  const url = new URL(link);

  assert.equal(url.searchParams.get('pickup[latitude]'), null);
  assert.equal(url.searchParams.get('dropoff[formatted_address]'), '10 Example Street, London');
});

test('Uber route rejects a destination with no usable coordinates or address', () => {
  assert.equal(buildPlannerUberLink({ name: 'First stop' }), null);
});

test('Planner taxi action sends the first stop to Uber', () => {
  assert.match(plannerComponent, /View route/);
  assert.match(plannerComponent, /View planner route for walking, transit and Uber/);
  assert.match(plannerComponent, /const firstStop = displayPlanSlots\[0\]/);
  assert.match(plannerComponent, /buildPlannerUberLink\(firstStop, coordinates\)/);
  assert.match(plannerComponent, /onPress=\{\(\) => void openFirstStopInUber\(\)\}/);
  assert.match(plannerComponent, /Uber from your location to \$\{displayPlanSlots\[0\]\.name\}/);
});
