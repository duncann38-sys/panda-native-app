import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const carousel = readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');

test('card photo navigation uses pagination dots without side arrows or a numeric counter', () => {
  assert.match(carousel, /venue-photo-dot-\$\{venueId\}-\$\{index\}/);
  assert.match(carousel, /accessibilityLabel=\{`Show photo \$\{index \+ 1\} of \$\{photos\.length\}`\}/);
  assert.doesNotMatch(carousel, /selectedIndex \+ 1\}\/\$\{photos\.length/);
  assert.doesNotMatch(carousel, /chevron-left|chevron-right|arrow-left|arrow-right/);
  assert.match(carousel, /horizontal\s+ pagingEnabled/);
  assert.match(carousel, /decelerationRate="fast"/);
});

test('Banging hides its dots in Discover and the Banging panel', () => {
  const venueCard = readFileSync(new URL('../components/VenueCard.tsx', import.meta.url), 'utf8');
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');

  assert.match(venueCard, /showPagination=\{showPhotoPagination && activitySurface !== 'banging' && !venue\.banging\}/);
  assert.match(photo, /showPagination=\{showPagination\}/);
  assert.match(carousel, /showPagination && photos\.length > 1/);
  assert.match(carousel, /horizontal\s+ pagingEnabled/);
});

test('Discover loads visible card photos first without mounting or prefetching adjacent images', () => {
  assert.match(carousel, /cachePolicy = 'memory'/);
  assert.match(carousel, /Image\.prefetch\(uri, cachePolicy\)/);
  assert.match(carousel, /prefetchAdjacentPhotos = false/);
  assert.match(carousel, /if \(!prefetchAdjacentPhotos\) return/);
  assert.match(carousel, /Math\.abs\(index - selectedIndex\) <= \(prefetchAdjacentPhotos \? 1 : 0\)/);
  assert.match(carousel, /priority=\{active \? requestPriority : 'low'\}/);
  assert.match(carousel, /ActivityIndicator/);
  assert.match(carousel, /prefetchedPhotoUris\.current\.clear\(\)/);
  assert.match(carousel, /loadedPhotoUris\.current\.has\(currentUri\)/);
  assert.match(carousel, /if \(index === selectedIndex\) preloadAdjacentPhotos\(index\)/);
  assert.match(carousel, /photoIndex - 1, photoIndex \+ 1/);
  assert.match(carousel, /testID=\{`venue-photo-underlay-\$\{venueId\}`\}/);
  assert.doesNotMatch(carousel, /underlayReleaseTimer|}, 180\)/);
  assert.match(carousel, /onFailure=\{\(\) => handlePhotoFailure\(index\)\}/);
  assert.match(carousel, /transition=\{transition\}/);
});

test('the detail hero shows the cached preview while full-resolution photos are ready', () => {
  const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');
  const venue = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  assert.match(gallery, /cachePolicy=\{cachePolicy\}/);
  assert.match(gallery, /Image\.prefetch\(uri, cachePolicy\)/);
  assert.match(venue, /activityContext\?\.surface === 'discovery'[\s\S]*?'memory-disk'\s*:\s*'memory'/);
  assert.match(venue, /venuePhotosFor\(venue, true, 900\)/);
  assert.match(gallery, /const uri = photo\.uri/);
  assert.match(gallery, /photoUriAtSize\(photo\.uri, 400\)/);
  assert.match(gallery, /horizontal\s+ pagingEnabled/);
  assert.match(gallery, /contentFit=\{contentFit\}/);
  assert.match(gallery, /contentFit=\{expanded \? 'contain' : 'cover'\}/);
  assert.doesNotMatch(gallery, /expandProgress|withTiming|interpolate/);
  assert.match(gallery, /prefetchedPhotoUris\.current\.clear\(\)/);
  assert.match(gallery, /loadedPhotoUris\.current\.has\(currentUri\)/);
  assert.match(gallery, /if \(!visible\) return/);
  assert.match(gallery, /if \(visible && index === activeIndex\) preloadAdjacentPhotos\(index\)/);
  assert.match(gallery, /priority=\{active \? 'high' : 'low'\}/);
});

test('off-screen Discover cards keep mounted images but lower their request priority', () => {
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');
  assert.match(photo, /mountedVisibility\.current\.started = true/);
  assert.match(photo, /requestPriority=\{photoVisibilitySurface && !isPhotoVisible \? 'low' : 'high'\}/);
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

test('native paging lets horizontal photo swipes stay separate from vertical scrolling', () => {
  assert.match(carousel, /directionalLockEnabled/);
  assert.match(carousel, /nestedScrollEnabled/);
  assert.match(carousel, /onScroll=\{selectPageFromOffset\}/);
});

test('pagination dots are touch targets that do not bubble into the venue card', () => {
  assert.match(carousel, /onPress=\{event => \{\s*event\.stopPropagation\(\);\s*goToPhoto\(index\);/);
  assert.match(carousel, /scrollRef\.current\?\.scrollTo\(\{ x: target \* containerWidth, y: 0, animated: true \}\)/);
});

test('listing and saved-favourite photos hide dots while remaining swipeable', () => {
  const suggestion = readFileSync(new URL('../components/SuggestionRow.tsx', import.meta.url), 'utf8');
  const newRestaurants = readFileSync(new URL('../app/new-restaurants.tsx', import.meta.url), 'utf8');

  assert.match(suggestion, /showPagination=\{false\}/);
  assert.match(carousel, /pagingEnabled/);
  assert.match(newRestaurants, /showPhotoPagination=\{false\}/);
});

test('Banging preloads adjacent venue covers in memory after the current cover loads', () => {
  const banging = readFileSync(new URL('../components/BangingDrawer.tsx', import.meta.url), 'utf8');
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');

  assert.match(banging, /for \(const adjacentIndex of \[currentIndex - 1, currentIndex \+ 1\]\)/);
  assert.match(banging, /Image\.prefetch\(uri, 'memory'\)/);
  assert.match(banging, /onPrimaryPhotoLoad=\{\(\) => preloadAdjacentVenueCovers\(index\)\}/);
  assert.match(banging, /if \(bangingVenues\.length > 1\) preloadAdjacentVenueCovers\(0\)/);
  assert.match(photo, /onFirstPhotoLoad=\{onFirstPhotoLoad\}/);
});

test('Banging keeps loaded hero images mounted when cards move offscreen', () => {
  const banging = readFileSync(new URL('../components/BangingDrawer.tsx', import.meta.url), 'utf8');
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');

  assert.match(banging, /removeClippedSubviews=\{false\}/);
  assert.match(banging, /windowSize=\{9\}/);
  assert.match(photo, /mountedVisibility\.current\.started = true/);
  assert.match(photo, /isPhotoVisible \|\| mountedVisibility\.current\.started/);
  assert.match(carousel, /cachePolicy = 'memory'/);
});

test('photo loading surfaces stay transparent instead of flashing green', () => {
  const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');
  const venue = readFileSync(new URL('../app/venue/[id].tsx', import.meta.url), 'utf8');
  const venueCard = readFileSync(new URL('../components/VenueCard.tsx', import.meta.url), 'utf8');

  assert.match(gallery, /backgroundColor: 'transparent'/);
  assert.match(venue, /height: heroHeight, backgroundColor: 'transparent'/);
  assert.match(venueCard, /backgroundColor: 'transparent'/);
  assert.match(venueCard, /backgroundColor: cardSurfaceColor/);
});
