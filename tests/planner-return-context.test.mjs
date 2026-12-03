import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-return-context.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { clearPlannerReturnContext, savePlannerReturnContext, takePlannerReturnContext } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

test('Planner back navigation restores locks, place and breakfast choice once', () => {
  savePlannerReturnContext({
    planIds: 'coffee,breakfast',
    lockedStops: '0:coffee',
    locationSelection: null,
    morningOption: 'proper-brekkie',
  }, 10_000);
  assert.deepEqual(takePlannerReturnContext('coffee,breakfast', 12_000), {
    planIds: 'coffee,breakfast',
    lockedStops: '0:coffee',
    locationSelection: null,
    morningOption: 'proper-brekkie',
    savedAt: 10_000,
  });
  assert.equal(takePlannerReturnContext('coffee,breakfast', 12_001), null);
});

test('Planner return state expires and never crosses to a different itinerary', () => {
  savePlannerReturnContext({
    planIds: 'a,b',
    lockedStops: '',
    locationSelection: null,
    morningOption: 'on-the-go',
  }, 1_000);
  assert.equal(takePlannerReturnContext('a,c', 1_100), null);
  savePlannerReturnContext({
    planIds: 'a,b',
    lockedStops: '',
    locationSelection: null,
    morningOption: 'on-the-go',
  }, 1_000);
  assert.equal(takePlannerReturnContext('a,b', 602_000), null);
  clearPlannerReturnContext();
});
