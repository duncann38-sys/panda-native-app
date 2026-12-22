import assert from 'node:assert/strict';
import test from 'node:test';
import { buildUberRideLink } from '../utils/uber-ride-link.ts';

test('Uber ride links use the current location and venue destination', () => {
  const url = buildUberRideLink({
    name: 'The London Peace Pagoda',
    formattedAddress: 'Carriage Dr N, London',
    lat: 51.478,
    lng: -0.161,
  });
  assert.ok(url);
  assert.match(url, /^https:\/\/m\.uber\.com\/ul\/\?action=setPickup&pickup=my_location&/);
  assert.match(url, /dropoff\[latitude\]=51\.478/);
  assert.match(url, /dropoff\[longitude\]=-0\.161/);
  assert.match(url, /Carriage%20Dr%20N%2C%20London/);
});

test('Uber ride links omit invalid coordinates and reject missing destinations', () => {
  const url = buildUberRideLink({ name: 'A venue', lat: 95, lng: 500 });
  assert.equal(url, 'https://m.uber.com/ul/?action=setPickup&pickup=my_location&dropoff[formatted_address]=A%20venue');
  assert.equal(buildUberRideLink({ name: ' ' }), null);
});
