import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const carousel = readFileSync(new URL('../components/VenuePhotoCarousel.tsx', import.meta.url), 'utf8');
const gallery = readFileSync(new URL('../components/VenueGallery.tsx', import.meta.url), 'utf8');

test('card photos use a native horizontal paging track like the August WAP', () => {
  assert.match(carousel, /<ScrollView[\s\S]{0,260}horizontal[\s\S]{0,80}pagingEnabled/);
  assert.match(carousel, /decelerationRate="fast"/);
  assert.match(carousel, /directionalLockEnabled/);
  assert.match(carousel, /onScroll=\{selectPageFromOffset\}/);
  assert.doesNotMatch(carousel, /PanResponder|gallerySwipeTargetIndex/);
});

test('the detail hero and clean viewer share the same swipe track without zoom animation', () => {
  assert.match(gallery, /<ScrollView[\s\S]{0,260}horizontal[\s\S]{0,80}pagingEnabled/);
  assert.match(gallery, /onScroll=\{selectPageFromOffset\}/);
  assert.match(gallery, /contentFit=\{contentFit\}/);
  assert.match(gallery, /contentFit=\{expanded \? 'contain' : 'cover'\}/);
  assert.doesNotMatch(gallery, /expandProgress|withTiming|interpolate|Animated\.View/);
  assert.doesNotMatch(gallery, /gallery-previous|gallery-next|styles\.venueName|styles\.counter/);
  assert.match(gallery, /backgroundColor: 'transparent'/);
  assert.match(gallery, /testID="gallery-photo-underlay"/);
  assert.match(gallery, /transition=\{160\}/);
});

test('cached 400px previews stay visible beneath the detail image', () => {
  const photo = readFileSync(new URL('../components/VenuePhoto.tsx', import.meta.url), 'utf8');
  assert.match(gallery, /const previewUri = photo\.previewUri \|\| photoUriAtSize\(photo\.uri, 400\)/);
  assert.match(gallery, /previewUri !== uri/);
  assert.match(gallery, /cachePolicy=\{cachePolicy\}/);
  assert.match(gallery, /cachePolicy = 'memory'/);
  assert.match(gallery, /transition=\{0\}/);
  assert.match(gallery, /const uri = photo\.uri/);
  assert.match(photo, /previewUri,/);
  assert.match(photo, /getBangingPhotoUri\(PANDA_PRODUCTION_API, venueId, index, photoName, true, 400\)/);
});

test('restaurant detail hero shows the cached preview before fetching the full-size photo', () => {
  const photoPage = gallery.slice(
    gallery.indexOf('function GalleryPhotoPage'),
    gallery.indexOf('export function VenueGallery'),
  );
  assert.match(photoPage, /const usePreviewOnly = !expanded && hasSeparatePreview && !previewFailed/);
  assert.match(photoPage, /onLoad=\{\(\) => \{\s*setPreviewLoaded\(true\)/);
  assert.match(photoPage, /\{!usePreviewOnly \? \(/);
  assert.match(photoPage, /!\(hasSeparatePreview && previewLoaded\)/);
  assert.doesNotMatch(photoPage, /if \(usePreviewOnly\) \{\s*setLoading\(false\);\s*onLoad\(\)/);
  assert.match(gallery, /expanded=\{expanded\}/);
});

test('visible and neighboring photos are prepared in memory before the next swipe', () => {
  assert.match(carousel, /loadedPhotoUris\.current\.has\(currentUri\)[\s\S]{0,80}preloadAdjacentPhotos\(selectedIndex\)/);
  assert.match(gallery, /loadedPhotoUris\.current\.has\(currentUri\)[\s\S]{0,80}preloadAdjacentPhotos\(activeIndex\)/);
  assert.match(carousel, /if \(index === selectedIndex\) preloadAdjacentPhotos\(index\)/);
  assert.match(gallery, /if \(visible && index === activeIndex\) preloadAdjacentPhotos\(index\)/);
  assert.match(carousel, /Image\.prefetch\(uri, cachePolicy\)/);
  assert.match(gallery, /Image\.prefetch\(uri, cachePolicy\)/);
  assert.match(carousel, /Math\.abs\(index - selectedIndex\) <= \(prefetchAdjacentPhotos \? 1 : 0\)/);
  assert.match(gallery, /Math\.abs\(index - activeIndex\) <= 1/);
  assert.match(carousel, /ActivityIndicator/);
  assert.match(gallery, /ActivityIndicator/);
  assert.doesNotMatch(gallery, /Loading next photo/);
});

test('the viewer keeps photo dots, close control and required Google credit', () => {
  assert.doesNotMatch(gallery, /venue-hero-photo-dot/);
  assert.match(gallery, /testID="gallery-pagination"/);
  assert.match(gallery, /testID=\{`gallery-photo-dot-\$\{index\}`\}/);
  assert.match(gallery, /accessibilityLabel="Close gallery"/);
  assert.match(gallery, /Photo by \$\{credit\}/);
});

test('the expanded viewer covers the venue card with a black backdrop', () => {
  const colors = readFileSync(new URL('../constants/colors.ts', import.meta.url), 'utf8');
  assert.match(gallery, /backgroundColor: visible \? colors\.photoViewerBackground : 'transparent'/);
  assert.match(colors, /photoViewerBackground:\s*'#000000'/);
  assert.match(gallery, /backgroundColor=\{expanded \? colors\.photoViewerBackground : 'transparent'\}/);
  assert.match(gallery, /underlayPhoto && !expanded/);
  assert.doesNotMatch(gallery, /underlayReleaseTimer|}, 180\)/);
  assert.match(gallery, /onFailure=\{\(\) => handlePhotoFailure\(index\)\}/);
});

test('tapping opens the simple WAP-style viewer while horizontal swipes stay native', () => {
  assert.match(gallery, /onPress=\{!visible \? onOpen : undefined\}/);
  assert.match(gallery, /nestedScrollEnabled/);
  assert.match(gallery, /decelerationRate="fast"/);
});
