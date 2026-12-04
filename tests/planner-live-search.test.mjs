import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { build } from 'esbuild';

const built = await build({
  entryPoints: [new URL('../utils/planner-live-search.ts', import.meta.url).pathname],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
});
const { plannerSearchRequestUrl, PLANNER_SEARCH_TARGET_VENUES } = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);
const plannerSource = await readFile(new URL('../components/PandaPlannerSheet.tsx', import.meta.url), 'utf8');
const discoverySource = await readFile(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
const plannerRulesSource = await readFile(new URL('../utils/planner-rules.ts', import.meta.url), 'utf8');
const routeCardSource = await readFile(new URL('../components/PlannerRouteCard.tsx', import.meta.url), 'utf8');

test('Planner typed-area searches use the requested area rather than phone GPS', () => {
  const url = new URL(plannerSearchRequestUrl('https://panda.example/', {
    mode: 'night',
    area: 'Chelsea',
    coordinates: null,
    stage: 'wide',
  }));
  assert.equal(url.pathname, '/api/partner/venues');
  assert.equal(url.searchParams.get('planner_pool'), '1');
  assert.equal(url.searchParams.get('mode'), 'night');
  assert.equal(url.searchParams.get('stage'), 'wide');
  assert.equal(url.searchParams.get('area'), 'Chelsea');
  assert.equal(url.searchParams.has('latitude'), false);
  assert.equal(url.searchParams.has('longitude'), false);
});

test('a selected Google landmark sends its exact coordinates to Planner search', () => {
  const url = new URL(plannerSearchRequestUrl('https://panda.example/', {
    mode: 'lunch',
    area: '',
    coordinates: { latitude: 51.48, longitude: -0.14 },
  }));
  assert.equal(url.searchParams.get('latitude'), '51.48');
  assert.equal(url.searchParams.get('longitude'), '-0.14');
  assert.equal(url.searchParams.has('area'), false);
});

test('current-location Planner search includes the device coordinates', () => {
  const url = new URL(plannerSearchRequestUrl('https://panda.example', {
    mode: 'morning',
    area: '',
    coordinates: { latitude: 51.46, longitude: -0.16 },
    morningOption: 'proper-brekkie',
  }));
  assert.equal(url.searchParams.get('latitude'), '51.46');
  assert.equal(url.searchParams.get('longitude'), '-0.16');
  assert.equal(url.searchParams.get('morningOption'), 'proper-brekkie');
  assert.equal(url.searchParams.get('stage'), 'near');
});

test('typed areas retain matching Discovery venues as a live-search fallback', () => {
  assert.match(plannerSource, /plannerDiscoveryVenueMatchesArea\(venue, locationQuery\)/);
  assert.match(plannerSource, /mergePlannerVenueSources\(areaDiscoveryVenues, remoteCandidates\)/);
  assert.match(plannerSource, /Showing \$\{locationQuery \? 'matching Discovery' : 'nearby'\} venues; live search unavailable/);
  assert.doesNotMatch(plannerSource, /locationQuery \? \[\] : liveVenues/);
});

test('Planner results render independently of asynchronous route checks', () => {
  assert.match(plannerSource, /const displayPlanSlots = planSlots/);
  assert.match(plannerSource, /Promise\.all\(routeLegs\.map\(async \(leg\)/);
  assert.match(plannerSource, /setRouteOptionsByLeg\(\(current\) => \(\{ \.\.\.current, \[leg\.key\]: options \}\)\)/);
  assert.doesNotMatch(plannerSource, /selectPlannerLegCandidate/);
  assert.doesNotMatch(plannerSource, /loadPlannerOriginWalkingRoute/);
  assert.match(plannerSource, /'walking',\s*controller\.signal/);
  assert.doesNotMatch(plannerSource, /loadPlannerLegOptions/);
  assert.match(plannerSource, /setRemoteCandidates\(combinedCandidates\)/);
  assert.match(plannerSource, /const routeLegsKey = routeLegs\.map/);
  assert.match(plannerSource, /}, \[open, routeLegsKey\]\)/);
  assert.match(routeCardSource, /Promise\.all\(legs\.flatMap/);
  assert.match(routeCardSource, /const modes = walking == null/);
  assert.match(routeCardSource, /modes\.map\(async \(mode\)/);
});

test('Planner widens its Google Places pool on Shuffle without any price-tier filter', () => {
  assert.equal(PLANNER_SEARCH_TARGET_VENUES, 60);
  assert.match(plannerSource, /searchStage === 'near' && shuffle >= 3/);
  assert.match(plannerSource, /remoteSearchStage !== 'near'.*planSlots\.some\(\(venue\) => !venue\)/s);
  assert.match(plannerSource, /sortPlannerCandidates\(candidates, mode, stopIndex, anchor\)/);
  assert.match(plannerRulesSource, /plannerPriceLevel\(second\.price\) - plannerPriceLevel\(first\.price\)/);
  assert.match(plannerRulesSource, /mode === 'morning' \|\| stopIndex > 0/);
  assert.match(plannerSource, /All price levels, including unpriced/);
  assert.doesNotMatch(plannerSource, /filterPlannerCandidatesByPrice/);
  assert.doesNotMatch(plannerSource, /accessibilityLabel=\{`Plan up to/);
});

test('Morning Planner shows both stops without a redundant style selector', () => {
  assert.match(plannerSource, /displayLabel: 'On the go'/);
  assert.match(plannerSource, /displayLabel: 'Proper breakfast'/);
  assert.doesNotMatch(plannerSource, /planner-morning-option-/);
  assert.doesNotMatch(plannerSource, /morningOptions/);
});

test('Planner adds direct Quick Reserve only for meal stops and never changes Discovery', () => {
  assert.match(plannerSource, /\/links\?intent=reservation/);
  assert.match(plannerSource, /Quick Reserve/);
  assert.match(plannerSource, /isMealRestaurant \? reservationUrls/);
  assert.match(plannerSource, /safePlannerReservationUrl/);
  assert.match(plannerSource, /PlannerReservationModal/);
  assert.match(plannerSource, /<PlannerRouteCard/);
  assert.match(discoverySource, /openingHours: result\.openingHours/);
});
