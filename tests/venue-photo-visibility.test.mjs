import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/venue-photo-visibility.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const {
  isVenuePhotoVisible,
  mergeVisibleVenuePhotoIds,
  publishVisibleVenuePhotos,
  subscribeVenuePhotoVisibility,
} = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);

test('photos begin loading as soon as either viewability threshold sees a card', () => {
  const regular = [
    { isViewable: true, item: { id: 'half-visible' } },
    { isViewable: false, item: { id: 'not-visible' } },
  ];
  const early = [
    { isViewable: true, item: { id: 'just-entered' } },
    { isViewable: true, item: { id: 'half-visible' } },
  ];

  assert.deepEqual(
    mergeVisibleVenuePhotoIds(regular, early).sort(),
    ['half-visible', 'just-entered'],
  );
});

test('only visible Discovery and Banging venues are marked for photo loading', () => {
  publishVisibleVenuePhotos('discovery', ['venue-a', 'venue-b']);
  publishVisibleVenuePhotos('banging', ['venue-c']);

  assert.equal(isVenuePhotoVisible('discovery', 'venue-a'), true);
  assert.equal(isVenuePhotoVisible('discovery', 'venue-c'), false);
  assert.equal(isVenuePhotoVisible('banging', 'venue-c'), true);
});

test('visibility changes notify only affected mounted photos', () => {
  let notifications = 0;
  const unsubscribe = subscribeVenuePhotoVisibility('banging', 'venue-a', () => {
    notifications += 1;
  });

  publishVisibleVenuePhotos('banging', ['venue-a']);
  publishVisibleVenuePhotos('banging', ['venue-a', 'venue-b']);
  publishVisibleVenuePhotos('banging', ['venue-b']);

  assert.equal(notifications, 2);
  assert.equal(isVenuePhotoVisible('banging', 'venue-a'), false);
  unsubscribe();
});
