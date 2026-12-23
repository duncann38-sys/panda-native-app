import assert from 'node:assert/strict';
import test from 'node:test';
import { getStayPhotoVenue, rememberStayPhotoVenue } from '../utils/stay-photo-session.ts';

test('the Stay photo session preserves every provider image through in-app navigation', () => {
  const venue = {
    id: 'expedia:hotel-photos-test',
    name: 'Photo gallery test hotel',
    photoUris: [
      { uri: 'https://images.trvl-media.com/one.jpg', attribution: 'Expedia' },
      { uri: 'https://images.trvl-media.com/two.jpg', attribution: 'Expedia' },
      { uri: 'https://images.trvl-media.com/three.jpg', attribution: 'Expedia' },
    ],
    photoCount: 3,
  };

  rememberStayPhotoVenue(venue);

  assert.equal(getStayPhotoVenue(venue.id), venue);
  assert.equal(getStayPhotoVenue(venue.id)?.photoUris?.length, 3);
});
