import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const card = read('../components/VenueCard.tsx');
const photo = read('../components/VenuePhoto.tsx');
const home = read('../app/(tabs)/index.tsx');
const venue = read('../app/venue/[id].tsx');

test('compact cards use smaller photos and Banging has no fade', () => {
  assert.match(card, /maxDimension=\{compact \? 400 : 900\}/);
  assert.match(card, /transition=\{editorial \? 0 : 180\}/);
  assert.match(card, /preferDirectPhotoNames=\{editorial && venue\.banging && !venue\.promoted && !venue\.premium\}/);
});

test('fresh photo names load directly without enabling image caching', () => {
  assert.match(photo, /api\/place-photo\?name=/);
  assert.match(photo, /preferDirectPhotoNames && !allowDetails/);
  assert.match(photo, /cachePolicy="none"/);
  assert.match(photo, /transition=\{transition\}/);
  assert.match(venue, /preferDirectPhotoNames=\{Boolean\(venue\.photoNames\?\.length\)\}/);
});

test('discovery caches remove photo references and attribution fields', () => {
  assert.match(home, /function withoutStoredPhotoReferences\(venue: Venue\)/);
  assert.match(home, /delete safe\.photoName/);
  assert.match(home, /delete safe\.photoNames/);
  assert.match(home, /delete safe\.primaryPhotoPath/);
  assert.match(home, /venues: value\.venues\.map\(withoutStoredPhotoReferences\)/);
  assert.match(home, /cached\.venues\.map\(withoutStoredPhotoReferences\)/);
});
