import assert from 'node:assert/strict';
import test from 'node:test';
import { retailOpeningTimeLabel } from '../utils/retail-opening-hours.ts';

const hours = [
  'Monday: 9:00 AM–5:00 PM',
  'Tuesday: 9:00 AM–12:00 PM, 1:00 PM–6:00 PM',
  'Wednesday: Closed',
];

test('retail cards show the current verified opening or closing time', () => {
  assert.equal(
    retailOpeningTimeLabel(hours, true, new Date(2026, 11, 22, 10, 0)),
    'Open until 12:00 PM',
  );
  assert.equal(
    retailOpeningTimeLabel(hours, false, new Date(2026, 11, 22, 8, 0)),
    'Opens 9:00 AM',
  );
  assert.equal(
    retailOpeningTimeLabel(hours, false, new Date(2026, 11, 22, 20, 0)),
    'Closed today',
  );
});

test('retail opening labels are omitted when the provider has no usable schedule', () => {
  assert.equal(retailOpeningTimeLabel(undefined, true), null);
  assert.equal(retailOpeningTimeLabel(['Tuesday: Check hours'], false, new Date(2026, 11, 22, 8, 0)), null);
  assert.equal(retailOpeningTimeLabel(['Tuesday: Closed'], false, new Date(2026, 11, 22, 8, 0)), 'Closed today');
});
