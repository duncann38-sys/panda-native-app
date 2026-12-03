import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const carousel = readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');

test('card photo navigation uses pagination dots without side arrows or a numeric counter', () => {
  assert.match(carousel, /venue-photo-dot-\$\{venueId\}-\$\{index\}/);
  assert.match(carousel, /accessibilityLabel=\{`Show photo \$\{index \+ 1\} of \$\{photos\.length\}`\}/);
  assert.doesNotMatch(carousel, /selectedIndex \+ 1\}\/\$\{photos\.length/);
  assert.doesNotMatch(carousel, /chevron-left|chevron-right|arrow-left|arrow-right/);
});

test('photo carousel keeps no-cache on-demand loading and leaves vertical gestures to the parent', () => {
  assert.match(carousel, /cachePolicy="none"/);
  assert.doesNotMatch(carousel, /Image\.prefetch|ActivityIndicator/);
  assert.match(carousel, /onMoveShouldSetPanResponderCapture/);
  assert.match(
    carousel,
    /Math\.abs\(gesture\.dx\) > 18 && Math\.abs\(gesture\.dx\) > Math\.abs\(gesture\.dy\) \* 1\.2/,
  );
  assert.match(carousel, /const updated = requestGalleryPhoto\(current, target, photos\.length\)/);
});

test('pagination dots are touch targets that do not bubble into the venue card', () => {
  assert.match(carousel, /onPress=\{event => \{\s*event\.stopPropagation\(\);\s*movePhoto\(index\);/);
  assert.match(carousel, /pointerEvents="none"/);
});
