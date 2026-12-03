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

test('Banging hides its dots while other photo carousels keep them', () => {
  const venueCard = readFileSync(new URL('../components/VenueCard.tsx', import.meta.url), 'utf8');
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');

  assert.match(venueCard, /showPagination=\{activitySurface !== 'banging'\}/);
  assert.match(photo, /showPagination=\{showPagination\}/);
  assert.match(carousel, /showPagination && photos\.length > 1/);
  assert.match(carousel, /onMoveShouldSetPanResponderCapture/);
});

test('card-only adjacent images use the memory cache and never touch disk', () => {
  assert.match(carousel, /cachePolicy=\{prefetchAdjacentPhotos \? 'memory' : 'none'\}/);
  assert.match(carousel, /Image\.prefetch\(uri, 'memory'\)/);
  assert.match(carousel, /prefetchAdjacentPhotos = false/);
  assert.doesNotMatch(carousel, /ActivityIndicator/);
  assert.match(carousel, /prefetchedPhotoUris\.current\.clear\(\)/);
  assert.match(carousel, /photoIndex - 1, photoIndex \+ 1/);
});

test('the detail hero prepares adjacent high-resolution viewer photos in memory', () => {
  const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');
  assert.match(gallery, /cachePolicy="memory"/);
  assert.match(gallery, /Image\.prefetch\(uri, 'memory'\)/);
  assert.match(gallery, /photoUriAtSize\(photo\.uri, 1200\)/);
  assert.match(gallery, /prefetchedPhotoUris\.current\.clear\(\)/);
});

test('photo-owner names are hidden on previews and credited in the larger viewer', () => {
  const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');
  const discover = readFileSync(new URL('../components/DiscoverVenueCard.tsx', import.meta.url), 'utf8');
  const suggestions = readFileSync(new URL('../components/SuggestionRow.tsx', import.meta.url), 'utf8');

  assert.doesNotMatch(gallery, /heroCredit/);
  assert.doesNotMatch(discover, /photoAttributions|photoCredit/);
  assert.doesNotMatch(suggestions, /photoAttributions|photoCredit/);
  assert.match(gallery, /Photo by \$\{credit\}/);
});

test('photo gestures capture only horizontal movement and leave vertical movement to the parent', () => {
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
