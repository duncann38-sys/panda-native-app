import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-schedule.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { plannerOpeningPeriodsFromText, plannerSlotTimeLabel, plannerVenueOpenForSlot } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

const monday = new Date(Date.UTC(2026, 11, 7, 10, 0));

test('Morning requires the venue to be open now', () => {
  assert.equal(plannerVenueOpenForSlot({ openNow: true }, 'morning', 'Coffee', 'on-the-go', monday), true);
  assert.equal(plannerVenueOpenForSlot({ openNow: false }, 'morning', 'Breakfast', 'proper-brekkie', monday), false);
});

test('Lunch and post-lunch drinks are checked at their planned hours', () => {
  const schedule = {
    utcOffsetMinutes: 0,
    currentOpeningPeriods: [
      { open: { day: 1, hour: 12, minute: 0 }, close: { day: 1, hour: 15, minute: 0 } },
    ],
  };
  assert.equal(plannerVenueOpenForSlot(schedule, 'lunch', 'Lunch', 'on-the-go', monday), true);
  assert.equal(plannerVenueOpenForSlot(schedule, 'lunch', 'Drinks', 'on-the-go', monday), true);
  assert.equal(plannerSlotTimeLabel('lunch', 'Lunch'), '1:00 PM');
  assert.equal(plannerSlotTimeLabel('lunch', 'Drinks'), '1:30 PM');
});

test('Late-night venues must remain open through 3 AM', () => {
  const openUntilThree = {
    utcOffsetMinutes: 0,
    regularOpeningPeriods: [
      { open: { day: 1, hour: 22, minute: 0 }, close: { day: 2, hour: 3, minute: 0 } },
    ],
  };
  const closesAtTwo = {
    utcOffsetMinutes: 0,
    regularOpeningPeriods: [
      { open: { day: 1, hour: 22, minute: 0 }, close: { day: 2, hour: 2, minute: 0 } },
    ],
  };
  const closesBeforeMidnight = {
    utcOffsetMinutes: 0,
    regularOpeningPeriods: [
      { open: { day: 1, hour: 22, minute: 0 }, close: { day: 1, hour: 23, minute: 45 } },
    ],
  };
  assert.equal(plannerVenueOpenForSlot(openUntilThree, 'night', 'Late night', 'on-the-go', monday), true);
  assert.equal(plannerVenueOpenForSlot(closesAtTwo, 'night', 'Late night', 'on-the-go', monday), false);
  assert.equal(plannerVenueOpenForSlot(closesBeforeMidnight, 'night', 'Late night', 'on-the-go', monday), false);
  assert.equal(plannerSlotTimeLabel('night', 'Late night'), '10:30 PM, 12:30 AM and open until 3:00 AM');
});

test('Discovery weekday hours verify Planner stops across midnight', () => {
  const hours = ['Monday: 10:00 PM – 3:00 AM', 'Tuesday: Closed'];
  const periods = plannerOpeningPeriodsFromText(hours);
  assert.equal(periods.length, 1);
  assert.equal(periods[0].open.day, 1);
  assert.equal(periods[0].close.day, 2);
  assert.equal(
    plannerVenueOpenForSlot({ openingHours: hours }, 'night', 'Late night', 'on-the-go', monday),
    true,
  );
  assert.equal(
    plannerVenueOpenForSlot(
      { openingHours: ['Monday: 10:00 PM – 2:00 AM', 'Tuesday: Closed'] },
      'night',
      'Late night',
      'on-the-go',
      monday,
    ),
    false,
  );
});

test('Missing opening periods fail closed for planned future-time stops', () => {
  assert.equal(plannerVenueOpenForSlot({}, 'night', 'Dinner', 'on-the-go', monday), false);
});
