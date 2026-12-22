import assert from 'node:assert/strict';
import test from 'node:test';
import {
  googlePriceEstimateLabel,
  normalizeGooglePriceRange,
} from '../utils/google-price-display.ts';

test('Google price ranges display only validated provider amounts and currencies', () => {
  const range = normalizeGooglePriceRange({
    startPrice: { currencyCode: 'GBP', units: '120', nanos: 0 },
    endPrice: { currencyCode: 'GBP', units: '180', nanos: 0 },
  });
  assert.deepEqual(range, {
    startPrice: { currencyCode: 'GBP', units: '120', nanos: 0 },
    endPrice: { currencyCode: 'GBP', units: '180', nanos: 0 },
  });
  assert.equal(
    googlePriceEstimateLabel(undefined, range),
    '£120–£180',
  );
  assert.equal(normalizeGooglePriceRange({ startPrice: { currencyCode: 'G1P', units: '120' } }), undefined);
});

test('Google price levels render as tiers and missing data is omitted', () => {
  assert.equal(googlePriceEstimateLabel('££', undefined), '££');
  assert.equal(googlePriceEstimateLabel('PRICE_LEVEL_VERY_EXPENSIVE', null), '££££');
  assert.equal(googlePriceEstimateLabel('', null), null);
  assert.doesNotMatch(googlePriceEstimateLabel('££', undefined) ?? '', /Google/i);
});
