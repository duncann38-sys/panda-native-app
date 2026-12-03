import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PandaLogo } from '@/components/PandaLogo';
import { VenuePhoto } from '@/components/VenuePhoto';
import { ReserveButton } from '@/components/ReserveButton';
import { PANDA_DISCOVERY_API, PANDA_RUNTIME_API } from '@/constants/services';
import { getPandaTimeMode } from '@/constants/panda-time';
import { useLiveVenues } from '@/context/live-venues';
import { classifyGooglePlace, type DiscoveryCategory } from '@/data/venue-categories';
import type { Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import { restorePlannerSnapshot } from '@/utils/planner-snapshot';
import { createPlannerProfileLoader, hasVerifiedPlannerFacts, retainPlannerSelection, verifyPlannerCandidates, type PlannerSelection } from '@/utils/planner-candidates';
import { mergePlannerVenueSources, plannerCandidateFactsFromDiscovery, type PlannerCandidateFacts } from '@/utils/planner-discovery-pool';
import { comparePlannerVenues, filterPlannerCandidatesByPrice, getDefaultPlannerMorningOption, plannerDistanceMeters, plannerLiveSearchQueries, plannerLocationQuery, plannerShuffleCandidate, plannerVenueMatchesArea, plannerVenueMatchesStop, plannerVenueWithinBudget, type PlannerMorningOption } from '@/utils/planner-rules';
import { fetchPlannerSearchQueries, plannerSearchRequestBody } from '@/utils/planner-live-search';
import { buildPlannerUberLink } from '@/utils/planner-uber-link';
import { buildPlannerTransitLink } from '@/utils/planner-transit-link';
import { loadPlannerRouteMatrix, PLANNER_LEG_MAX_WALK_MINUTES, PLANNER_LEG_MAX_TRANSIT_MINUTES, PLANNER_LEG_MAX_UBER_MINUTES, PLANNER_ROUTE_MATRIX_LIMIT, selectPlannerLegCandidate, type PlannerRouteMeasurements } from '@/utils/planner-route-matrix';
import { loadPlannerOriginWalkingRoute, PLANNER_MAX_WALK_MINUTES, plannerWalkWithinLimit } from '@/utils/planner-walking-route';
import { plannerSlotTimeLabel, type PlannerOpeningPeriod } from '@/utils/planner-schedule';

const loadPlannerProfile = createPlannerProfileLoader(PANDA_DISCOVERY_API);

export type PlannerMode = 'morning' | 'lunch' | 'night';

type PlannerStop = {
  icon: string;
  label: string;
  displayLabel?: string;
};

export type PlannerSearchResult = {
  id: string;
  name: string;
  address: string;
  fullAddress?: string;
  lat?: number;
  lng?: number;
  type: string;
  rating?: number;
  ratingCount?: number;
  price?: string;
  openNow?: boolean;
  detailsDeferred?: boolean;
  openingHours?: string[];
  regularOpeningPeriods?: PlannerOpeningPeriod[];
  currentOpeningPeriods?: PlannerOpeningPeriod[];
  utcOffsetMinutes?: number | null;
  servesBreakfast?: boolean | null;
  servesBrunch?: boolean | null;
  servesLunch?: boolean | null;
  servesDinner?: boolean | null;
  servesCocktails?: boolean | null;
  phone?: string;
  neighborhood?: string;
  website?: string;
  menuLink?: string;
  mapsUri?: string;
  directionsLink?: string;
  photoAttribution?: string;
  photoNames?: Array<{ name: string; attribution: string }>;
  photoName?: string;
  photoCount?: number;
  distanceMeters?: number;
  primaryType?: string;
  types?: string[];
  categories?: DiscoveryCategory[];
};

type PlannerOriginWalkStatus = 'checking' | 'reachable' | 'tooLong' | 'unavailable' | 'limitReached';

function plannerOriginKey(coordinates: { latitude: number; longitude: number } | null) {
  return coordinates
    ? `${coordinates.latitude.toFixed(4)},${coordinates.longitude.toFixed(4)}`
    : '';
}

const PLAN_MODES: Record<PlannerMode, { emoji: string; title: string; stops: PlannerStop[]; greetings: string[] }> = {
  morning: {
    emoji: '🌅',
    title: 'Plan my morning',
    greetings: [
      'A quick morning stop and a proper breakfast — Panda has found both nearby.',
      'Rise and shine — your easy-going morning is ready to roll. 🐼',
    ],
    stops: [
      { icon: '☕', label: 'Coffee', displayLabel: 'On the go' },
      { icon: '🍳', label: 'Breakfast', displayLabel: 'Proper breakfast' },
    ],
  },
  lunch: {
    emoji: '🍽️',
    title: 'Plan my lunch',
    greetings: [
      'Excellent choice — your lunch break just got promoted to main-character status. 🐼',
      'No sad desk lunch today — Panda has lined up something worth leaving the house for.',
    ],
    stops: [
      { icon: '🥗', label: 'Lunch' },
      { icon: '🍸', label: 'Drinks' },
    ],
  },
  night: {
    emoji: '🌙',
    title: 'Plan my night',
    greetings: [
      'You have excellent taste — Panda has lined up a night worth leaving the sofa for. 🐼',
      'Consider the evening upgraded: good food, great drinks and absolutely no boring plans.',
    ],
    stops: [
      { icon: '🍽️', label: 'Dinner' },
      { icon: '🍸', label: 'Drinks' },
      { icon: '🌙', label: 'Late night' },
    ],
  },
};

const PRICE_OPTIONS = ['£', '££', '£££'] as const;
const PLANNER_ORIGIN_ROUTE_CHECK_LIMIT = 16;
function normalizePlannerPrice(value?: string): (typeof PRICE_OPTIONS)[number] | null {
  if (value === '££££') return '£££';
  if (value === '£££' || value === '££' || value === '£') return value;
  return null;
}
const AREA_SUGGESTIONS = [
  'Chelsea',
  'Soho',
  'Covent Garden',
  'Battersea',
  'Shoreditch',
  'Camden',
  'Clapham',
  'Brixton',
  'Islington',
  'Greenwich',
] as const;
function defaultMode(): PlannerMode {
  return getPandaTimeMode();
}

function plannerCategory(category: string): Venue['category'] {
  const normalized = category.toLowerCase();
  if (normalized.includes('coffee') || normalized.includes('cafe') || normalized.includes('bakery')) return 'Coffee';
  if (normalized.includes('pub')) return 'Pub';
  if (normalized.includes('bar') || normalized.includes('cocktail')) return 'Bar';
  return 'Restaurant';
}

export function venueFromSearchResult(
  result: PlannerSearchResult,
  location = '',
): Venue {
  const categories = Array.isArray(result.categories) ? result.categories : [];
  const openingHours = Array.isArray(result.openingHours)
    ? result.openingHours.filter((value): value is string => typeof value === 'string')
    : undefined;
  const classification = classifyGooglePlace({
    primaryType: result.primaryType,
    types: result.types,
    type: result.type,
    name: result.name,
  });
  const discoveryCategories = [...new Set([
    ...classification.categories,
    ...categories,
  ])];
  const category = discoveryCategories.includes('Coffee')
    ? 'Coffee'
    : discoveryCategories.includes('Pubs')
      ? 'Pub'
      : discoveryCategories.some((tag) => ['Bar', 'Drinks', 'Nightlife'].includes(tag))
        ? 'Bar'
        : plannerCategory(result.type);
  const todayIndex = (new Date().getDay() + 6) % 7;
  const todayHours = openingHours?.[todayIndex]?.replace(/^[^:]+:\s*/, '');
  const mapsUri =
    result.directionsLink
    || result.mapsUri
    || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(result.name)}&query_place_id=${encodeURIComponent(result.id)}`;
  return {
    id: result.id,
    name: result.name,
    neighborhood: result.neighborhood || (location === 'Nearby' ? location : ''),
    category,
    type: result.type,
    distance: 'Live route',
    walkingTime: 'Directions available',
    rating: typeof result.rating === 'number' && Number.isFinite(result.rating) ? result.rating.toFixed(1) : '',
    ratingCount: typeof result.ratingCount === 'number' && Number.isFinite(result.ratingCount) ? result.ratingCount : 0,
    price: result.price ?? '',
    distanceMeters: typeof result.distanceMeters === 'number' && Number.isFinite(result.distanceMeters) ? result.distanceMeters : 0,
    description: result.fullAddress || result.address || result.type,
    hours: todayHours ?? 'Live hours unavailable',
    openingHours,
    feature: result.type,
    fullAddress: result.fullAddress || result.address,
    latitude: result.lat,
    longitude: result.lng,
    openNow: result.openNow === true,
    website: result.website || result.menuLink || mapsUri,
    mapsUri,
    phone: result.phone ?? '',
    premium: false,
    banging: false,
    promoted: false,
    photoNames: result.photoNames,
    photoAttributions: result.photoAttribution ? [result.photoAttribution] : [],
    photoName: result.photoNames?.[0]?.name || result.photoName,
    photoCount: result.photoCount ?? result.photoNames?.length ?? 0,
    detailsDeferred: result.detailsDeferred === true,
    discoveryCategories,
  };
}

function eligiblePlannerStopCandidates(
  sourceVenues: Venue[],
  used: Set<string>,
  mode: PlannerMode,
  label: string,
  morningOption: PlannerMorningOption,
  candidateFacts: Record<string, PlannerCandidateFacts>,
  price: string,
  locationQuery: string,
  stopIndex: number,
  rejectedFirstStopIds: Set<string>,
) {
  return sourceVenues.filter((venue) => {
    if (used.has(venue.id)) return false;
    if (!hasVerifiedPlannerFacts(venue) || !plannerVenueWithinBudget(venue, price)) return false;
    if (!plannerVenueMatchesArea(venue, locationQuery)) return false;
    if (stopIndex === 0 && rejectedFirstStopIds.has(venue.id)) return false;
    return plannerVenueMatchesStop(venue, mode, label, morningOption, candidateFacts[venue.id]);
  });
}

function getPlan(
  mode: PlannerMode,
  price: string,
  location: string,
  offset: number,
  currentLocationVenues: Venue[],
  currentLocationCoordinates: { latitude: number; longitude: number } | null,
  morningOption: PlannerMorningOption,
  candidateFacts: Record<string, PlannerCandidateFacts>,
  rejectedFirstStopIds: Set<string>,
  routeMeasurements: Record<string, PlannerRouteMeasurements> = {},
  requestedArea = '',
): Array<Venue | null> {
  const used = new Set<string>();
  const locationQuery = plannerLocationQuery(requestedArea || location);
  const sourceVenues = locationQuery
    ? currentLocationVenues
    : currentLocationCoordinates
      ? currentLocationVenues.filter((venue) => !venue.id.startsWith('osm:') && venue.source !== 'openstreetmap')
      : [];
  const nearby = sourceVenues.filter((venue) => {
    const withinPrice = hasVerifiedPlannerFacts(venue) && plannerVenueWithinBudget(venue, price);
    const withinArea = plannerVenueMatchesArea(venue, locationQuery);
    return withinPrice && withinArea;
  });
  if (locationQuery && !nearby.length) return PLAN_MODES[mode].stops.map(() => null);

  const source = nearby;
  const selected: Array<Venue | null> = [];
  PLAN_MODES[mode].stops.forEach((stop, stopIndex) => {
    const previousVenue = stopIndex > 0 ? selected[stopIndex - 1] : null;
    const anchor = previousVenue ?? (locationQuery ? null : currentLocationCoordinates);
    const candidates = eligiblePlannerStopCandidates(
      source,
      used,
      mode,
      stop.label,
      morningOption,
      candidateFacts,
      price,
      locationQuery,
      stopIndex,
      rejectedFirstStopIds,
    ).sort((first, second) => {
      const firstDistance = anchor
        ? plannerDistanceMeters(anchor, first)
        : Number.isFinite(first.distanceMeters) ? first.distanceMeters : Number.POSITIVE_INFINITY;
      const secondDistance = anchor
        ? plannerDistanceMeters(anchor, second)
        : Number.isFinite(second.distanceMeters) ? second.distanceMeters : Number.POSITIVE_INFINITY;
      return firstDistance - secondDistance || comparePlannerVenues(first, second);
    });
    const venue = previousVenue
      ? selectPlannerLegCandidate(
        candidates.slice(0, PLANNER_ROUTE_MATRIX_LIMIT),
        previousVenue,
        routeMeasurements[previousVenue.id],
        offset,
      ).venue
      : plannerShuffleCandidate(candidates, offset);
    if (!venue) {
      selected.push(null);
      return;
    }
    used.add(venue.id);
    selected.push(venue);
  });
  return selected;
}

function plannerRouteMatrixCovers(
  measurements: Record<string, number | null> | undefined,
  venues: Venue[],
) {
  return Boolean(measurements && venues.every((venue) =>
    Object.prototype.hasOwnProperty.call(measurements, venue.id),
  ));
}

export function PandaPlannerSheet({
  initialLocation,
  initialMode,
  initialPlanIds,
  initialPlanVenues,
  initialPrice,
  onOpenMap,
  onOpenDirections,
  onOpenVenue,
  openRequest,
}: {
  initialLocation?: string;
  initialMode?: PlannerMode;
  initialPlanIds?: string;
  initialPlanVenues?: string;
  initialPrice?: string;
  onOpenMap: (
    plan: Venue[],
    mode: PlannerMode,
    context: { price: string; location: string },
  ) => void;
  onOpenDirections: (
    venue: Venue,
    context: { plan: Venue[]; mode: PlannerMode; price: string; location: string },
  ) => void;
  onOpenVenue: (
    venue: Venue,
    context: { plan: Venue[]; mode: PlannerMode; price: string; location: string },
  ) => void;
  openRequest?: string;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { liveVenues, coordinates } = useLiveVenues();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<PlannerMode>(initialMode ?? defaultMode);
  const [price, setPrice] = useState<(typeof PRICE_OPTIONS)[number]>(
    normalizePlannerPrice(initialPrice) ?? '££',
  );
  const [morningOption, setMorningOption] = useState<PlannerMorningOption>(getDefaultPlannerMorningOption);
  const [location, setLocation] = useState(initialLocation || 'Current location');
  const [locationFocused, setLocationFocused] = useState(false);
  const [shuffle, setShuffle] = useState(0);
  const [remoteCandidates, setRemoteCandidates] = useState<Venue[] | null>(null);
  const [remoteLocation, setRemoteLocation] = useState('');
  const [remoteMode, setRemoteMode] = useState<PlannerMode | null>(null);
  const [remoteMorningOption, setRemoteMorningOption] = useState<PlannerMorningOption | null>(null);
  const [remotePrice, setRemotePrice] = useState<string | null>(null);
  const [remoteCandidateFacts, setRemoteCandidateFacts] = useState<Record<string, PlannerCandidateFacts>>({});
  const [remoteSearchState, setRemoteSearchState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [remoteAreaUnavailable, setRemoteAreaUnavailable] = useState(false);
  const [originWalkingStates, setOriginWalkingStates] = useState<Record<string, PlannerOriginWalkStatus>>({});
  const [routeMeasurements, setRouteMeasurements] = useState<Record<string, PlannerRouteMeasurements>>({});
  const routeMatrixInFlight = useRef(new Set<string>());
  const stableSelection = useRef<PlannerSelection | null>(null);
  const restoredPlan = useMemo(() => {
    const ids = String(initialPlanIds || '').split(',').filter(Boolean);
    const normalizedInitialPrice = normalizePlannerPrice(initialPrice);
    if (
      ids.length !== PLAN_MODES[mode].stops.length || shuffle !== 0
      || (initialMode && mode !== initialMode)
      || (normalizedInitialPrice && price !== normalizedInitialPrice)
      || location !== (initialLocation || 'Current location')
    ) return null;
    const snapshot = restorePlannerSnapshot(initialPlanVenues, ids);
    const restored = ids.map((id) => snapshot?.find((venue) => venue.id === id) ?? liveVenues.find((venue) => venue.id === id));
    return restored.every((venue) => venue && hasVerifiedPlannerFacts(venue)) ? (restored as Venue[]) : null;
  }, [initialPlanIds, initialPlanVenues, initialMode, initialPrice, initialLocation, location, mode, price, shuffle, liveVenues]);
  const config = PLAN_MODES[mode];
  const locationQuery = plannerLocationQuery(location);
  const currentOriginKey = plannerOriginKey(coordinates);
  const rejectedFirstStopIds = useMemo(
    () => new Set(Object.entries(originWalkingStates)
      .filter(([key, status]) => key.startsWith(`${currentOriginKey}|`) && status === 'tooLong')
      .map(([key]) => key.slice(currentOriginKey.length + 1))),
    [currentOriginKey, originWalkingStates],
  );
  const discoveryCandidateFacts = useMemo(
    () => Object.fromEntries(liveVenues
      .filter((venue) => venue && typeof venue.id === 'string')
      .map((venue) => [venue.id, plannerCandidateFactsFromDiscovery(venue)])),
    [liveVenues],
  );
  const localPlan = useMemo(
    () => restoredPlan ?? getPlan(
      mode, price, locationQuery || location, shuffle, locationQuery ? [] : liveVenues, coordinates,
      morningOption, discoveryCandidateFacts, rejectedFirstStopIds, routeMeasurements, locationQuery,
    ),
    [coordinates, discoveryCandidateFacts, liveVenues, location, locationQuery, mode, morningOption, price, rejectedFirstStopIds, restoredPlan, routeMeasurements, shuffle],
  );
  const needsSupplementalSearch = !restoredPlan
    && (Boolean(locationQuery) || localPlan.some((venue) => !venue));
  const gpsLatitude = locationQuery ? undefined : coordinates?.latitude;
  const gpsLongitude = locationQuery ? undefined : coordinates?.longitude;
  const supplementalSourceVenues = useMemo(
    () => remoteCandidates
      ? mergePlannerVenueSources(locationQuery ? [] : liveVenues, remoteCandidates)
      : null,
    [liveVenues, locationQuery, remoteCandidates],
  );
  const supplementalCandidateFacts = useMemo(
    () => locationQuery ? remoteCandidateFacts : { ...discoveryCandidateFacts, ...remoteCandidateFacts },
    [discoveryCandidateFacts, locationQuery, remoteCandidateFacts],
  );
  const remotePlan = useMemo(
    () => remoteCandidates && remoteMode === mode && remotePrice === price && remoteMorningOption === morningOption
      ? getPlan(
        mode, price, locationQuery || 'Current location', shuffle, supplementalSourceVenues ?? remoteCandidates,
        locationQuery ? null : coordinates, morningOption, supplementalCandidateFacts,
        rejectedFirstStopIds, routeMeasurements, remoteLocation,
      )
      : null,
    [coordinates, locationQuery, mode, morningOption, price, remoteCandidateFacts, remoteCandidates, remoteLocation, remoteMode, remoteMorningOption, remotePrice, rejectedFirstStopIds, routeMeasurements, shuffle, supplementalCandidateFacts, supplementalSourceVenues],
  );
  const proposedSlots = remotePlan && remoteLocation === locationQuery && remoteMode === mode
      && remotePrice === price && remoteMorningOption === morningOption
    ? remotePlan
    : localPlan;
  const routePlanMatchesRemote = Boolean(remoteCandidates
    && remoteLocation === locationQuery
    && remoteMode === mode
    && remotePrice === price
    && remoteMorningOption === morningOption);
  const routeSourceVenues = routePlanMatchesRemote
    ? supplementalSourceVenues ?? remoteCandidates ?? []
    : locationQuery ? [] : liveVenues;
  const routeCandidateFacts = routePlanMatchesRemote
    ? supplementalCandidateFacts
    : discoveryCandidateFacts;
  const selectionKey = JSON.stringify([
    mode, price, locationQuery, morningOption, shuffle, [...rejectedFirstStopIds].sort(),
    routeMeasurements, openRequest,
  ]);
  const selection = retainPlannerSelection(stableSelection.current, selectionKey, proposedSlots, config.stops.length);
  const planSlots = selection.venues;
  const firstOriginWalkingKey = !locationQuery && !restoredPlan && planSlots[0] && coordinates
    ? `${currentOriginKey}|${planSlots[0].id}`
    : '';
  const firstOriginWalkingStatus = firstOriginWalkingKey
    ? originWalkingStates[firstOriginWalkingKey]
    : undefined;
  const originWalkingStatesRef = useRef(originWalkingStates);
  originWalkingStatesRef.current = originWalkingStates;
  const originWalkAttempts = Object.entries(originWalkingStates)
    .filter(([key, status]) => key.startsWith(`${currentOriginKey}|`)
      && status !== 'checking' && status !== 'limitReached')
    .length;
  const firstStopChecking = Boolean(firstOriginWalkingKey && firstOriginWalkingStatus !== 'reachable');

  useEffect(() => {
    if (!open || locationQuery || restoredPlan || !coordinates || !planSlots[0] || !firstOriginWalkingKey) {
      return undefined;
    }
    if (originWalkingStatesRef.current[firstOriginWalkingKey]) return undefined;
    if (originWalkAttempts >= PLANNER_ORIGIN_ROUTE_CHECK_LIMIT) {
      setOriginWalkingStates((current) => ({ ...current, [firstOriginWalkingKey]: 'limitReached' }));
      return undefined;
    }

    const controller = new AbortController();
    let disposed = false;
    const timeout = setTimeout(() => {
      controller.abort();
      if (!disposed) {
        setOriginWalkingStates((current) => ({ ...current, [firstOriginWalkingKey]: 'unavailable' }));
      }
    }, 12_000);
    setOriginWalkingStates((current) => ({ ...current, [firstOriginWalkingKey]: 'checking' }));
    void loadPlannerOriginWalkingRoute(
      planSlots[0],
      coordinates,
      PANDA_RUNTIME_API,
      controller.signal,
    )
      .then((route) => {
        if (controller.signal.aborted) return;
        setOriginWalkingStates((current) => ({
          ...current,
          [firstOriginWalkingKey]: plannerWalkWithinLimit(route.durationMinutes) ? 'reachable' : 'tooLong',
        }));
      })
      .catch(() => {
        if (!controller.signal.aborted && !disposed) {
          setOriginWalkingStates((current) => ({ ...current, [firstOriginWalkingKey]: 'unavailable' }));
        }
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      disposed = true;
      clearTimeout(timeout);
      controller.abort();
      if (originWalkingStatesRef.current[firstOriginWalkingKey] === 'checking') {
        setOriginWalkingStates((current) => {
          if (current[firstOriginWalkingKey] !== 'checking') return current;
          const next = { ...current };
          delete next[firstOriginWalkingKey];
          return next;
        });
      }
    };
  }, [coordinates, firstOriginWalkingKey, locationQuery, open, originWalkAttempts, planSlots, restoredPlan]);

  useEffect(() => {
    if (!open || restoredPlan || firstStopChecking || !planSlots[0]) return undefined;
    let active = true;
    const controller = new AbortController();
    let requestKey = '';

    const verifyNextLeg = async () => {
      for (let stopIndex = 1; stopIndex < config.stops.length; stopIndex += 1) {
        const origin = planSlots[stopIndex - 1];
        if (!origin) return;
        const used = new Set(planSlots.slice(0, stopIndex)
          .filter((venue): venue is Venue => Boolean(venue))
          .map((venue) => venue.id));
        const destinations = eligiblePlannerStopCandidates(
          routeSourceVenues,
          used,
          mode,
          config.stops[stopIndex].label,
          morningOption,
          routeCandidateFacts,
          price,
          locationQuery,
          stopIndex,
          new Set(),
        )
          .sort((first, second) => plannerDistanceMeters(origin, first) - plannerDistanceMeters(origin, second))
          .slice(0, PLANNER_ROUTE_MATRIX_LIMIT);
        if (!destinations.length) return;

        const current = routeMeasurements[origin.id] ?? {};
        const walkingComplete = plannerRouteMatrixCovers(current.walking, destinations);
        const hasWalkable = walkingComplete && destinations.some((venue) => {
          const minutes = current.walking?.[venue.id];
          return typeof minutes === 'number' && minutes <= PLANNER_LEG_MAX_WALK_MINUTES;
        });
        const transitComplete = plannerRouteMatrixCovers(current.transit, destinations);
        const hasTransitOption = transitComplete && destinations.some((venue) => {
          const minutes = current.transit?.[venue.id];
          return typeof minutes === 'number' && minutes <= PLANNER_LEG_MAX_TRANSIT_MINUTES;
        });
        const drivingComplete = plannerRouteMatrixCovers(current.driving, destinations);
        const travelMode = !walkingComplete
          ? 'walking'
          : !hasWalkable && !transitComplete
            ? 'transit'
            : !hasWalkable && !hasTransitOption && !drivingComplete
              ? 'driving'
              : null;
        if (!travelMode) continue;

        const destinationIds = destinations.map((venue) => venue.id);
        requestKey = `${origin.id}|${travelMode}|${destinationIds.join(',')}`;
        if (routeMatrixInFlight.current.has(requestKey)) return;
        routeMatrixInFlight.current.add(requestKey);
        try {
          const result = await loadPlannerRouteMatrix(
            PANDA_RUNTIME_API,
            origin.id,
            destinationIds,
            travelMode,
            controller.signal,
          );
          if (active && !controller.signal.aborted) {
            setRouteMeasurements((previous) => ({
              ...previous,
              [origin.id]: { ...previous[origin.id], [travelMode]: result },
            }));
          }
        } catch {
          if (active && !controller.signal.aborted) {
            setRouteMeasurements((previous) => ({
              ...previous,
              [origin.id]: {
                ...previous[origin.id],
                [travelMode]: Object.fromEntries(destinationIds.map((id) => [id, null])),
              },
            }));
          }
        } finally {
          routeMatrixInFlight.current.delete(requestKey);
        }
        return;
      }
    };

    void verifyNextLeg();
    return () => {
      active = false;
      controller.abort();
      if (requestKey) routeMatrixInFlight.current.delete(requestKey);
    };
  }, [
    config.stops,
    firstStopChecking,
    locationQuery,
    mode,
    morningOption,
    open,
    planSlots,
    price,
    restoredPlan,
    routeCandidateFacts,
    routeMeasurements,
    routeSourceVenues,
  ]);

  let allPreviousLegsVerified = !firstStopChecking && Boolean(planSlots[0]);
  const displayPlanSlots = planSlots.map((venue, index) => {
    if (!venue || !allPreviousLegsVerified) {
      allPreviousLegsVerified = false;
      return null;
    }
    if (index === 0) return venue;
    const origin = planSlots[index - 1];
    if (!origin) {
      allPreviousLegsVerified = false;
      return null;
    }
    const leg = selectPlannerLegCandidate([venue], origin, routeMeasurements[origin.id]);
    if (!leg.confirmed || !leg.venue) {
      allPreviousLegsVerified = false;
      return null;
    }
    return venue;
  });
  useEffect(() => {
    stableSelection.current = open ? selection : null;
  }, [open, selection]);
  const plan = displayPlanSlots.filter((venue): venue is Venue => Boolean(venue));
  const openFirstStopInUber = async () => {
    const firstStop = displayPlanSlots[0];
    if (!firstStop) return;
    const url = buildPlannerUberLink(firstStop, coordinates);
    if (!url) {
      Alert.alert('Uber destination unavailable', 'This first stop does not have a usable address yet.');
      return;
    }
    try {
      await Linking.openURL(url);
      setOpen(false);
    } catch {
      Alert.alert('Could not open Uber', 'Check your connection or open Uber and try again.');
    }
  };
  const displayedLocation = locationQuery
    ? locationQuery.replace(/\b\w/g, (letter) => letter.toUpperCase())
    : 'Current location';
  const locationSuggestions = AREA_SUGGESTIONS.filter((area) =>
    !locationQuery || area.toLowerCase().includes(locationQuery),
  );
  const resetRemoteSearch = () => {
    setRemoteCandidates(null);
    setRemoteLocation('');
    setRemoteMode(null);
    setRemoteMorningOption(null);
    setRemotePrice(null);
    setRemoteCandidateFacts({});
    setRemoteAreaUnavailable(false);
    setRemoteSearchState('idle');
  };
  const openUberForLeg = async (destination: Venue, origin: Venue) => {
    const pickup = typeof origin.latitude === 'number' && typeof origin.longitude === 'number'
      ? { latitude: origin.latitude, longitude: origin.longitude }
      : null;
    const url = buildPlannerUberLink(destination, pickup);
    if (!url) {
      Alert.alert('Uber destination unavailable', 'This stop does not have a usable address yet.');
      return;
    }
    try {
      await Linking.openURL(url);
      setOpen(false);
    } catch {
      Alert.alert('Could not open Uber', 'Check your connection or open Uber and try again.');
    }
  };
  const openTransitForLeg = async (destination: Venue, origin: Venue) => {
    const url = buildPlannerTransitLink(origin, destination);
    if (!url) {
      Alert.alert('Transit directions unavailable', 'These stops do not have usable map coordinates yet.');
      return;
    }
    try {
      await Linking.openURL(url);
      setOpen(false);
    } catch {
      Alert.alert('Could not open directions', 'Check your connection and try again.');
    }
  };

  useEffect(() => {
    if (!open || restoredPlan || !needsSupplementalSearch) {
      setRemoteSearchState('idle');
      setRemoteAreaUnavailable(false);
      if (!open) {
        setRemoteCandidates(null);
        setRemoteLocation('');
        setRemoteMode(null);
        setRemoteMorningOption(null);
        setRemotePrice(null);
        setRemoteCandidateFacts({});
        setRemoteSearchState('idle');
      }
      return undefined;
    }
    if (needsSupplementalSearch && !locationQuery && !coordinates) {
      setRemoteSearchState('error');
      return undefined;
    }
    if (remoteCandidates && remoteLocation === locationQuery && remoteMode === mode
      && remotePrice === price && remoteMorningOption === morningOption) return undefined;

    let active = true;
    const controller = new AbortController();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    setRemoteCandidates(null);
    setRemoteLocation(locationQuery);
    setRemoteMode(mode);
    setRemoteMorningOption(morningOption);
    setRemotePrice(price);
    setRemoteCandidateFacts({});
    setRemoteAreaUnavailable(false);
    setRemoteSearchState('loading');
    const timer = setTimeout(() => {
      deadline = setTimeout(() => {
        controller.abort();
        if (active) setRemoteSearchState('error');
      }, 15_000);
      const requestBodies = plannerLiveSearchQueries(mode, locationQuery, morningOption, price)
        .map((query) => plannerSearchRequestBody(
          query,
          plannerLocationQuery(locationQuery),
          coordinates,
        ));
      void fetchPlannerSearchQueries<PlannerSearchResult>(
        `${PANDA_DISCOVERY_API}/api/panda-ai`,
        requestBodies,
        controller.signal,
      )
        .then(async (payload) => {
          if (!active) return;
          if (payload.areaUnavailable) {
            setRemoteCandidates([]);
            setRemoteAreaUnavailable(true);
            setRemoteSearchState('error');
            return;
          }
          const candidates = Array.isArray(payload.venues)
            ? payload.venues.filter((candidate) => candidate
              && typeof candidate.id === 'string'
              && typeof candidate.name === 'string'
              && typeof candidate.type === 'string')
            : [];
          const factsById: Record<string, PlannerCandidateFacts> = {};
          for (const candidate of candidates) {
            factsById[candidate.id] = {
              servesBreakfast: candidate.servesBreakfast,
              servesBrunch: candidate.servesBrunch,
              servesLunch: candidate.servesLunch,
              servesDinner: candidate.servesDinner,
              servesCocktails: candidate.servesCocktails,
            };
          }
          const areaCandidates = candidates
            .map((candidate) => venueFromSearchResult(candidate))
            .filter((venue) => !locationQuery || plannerVenueMatchesArea(venue, locationQuery));
          const priceCandidates = filterPlannerCandidatesByPrice(areaCandidates, price);
          const verified = await verifyPlannerCandidates(
            priceCandidates,
            loadPlannerProfile,
            controller.signal,
          );
          if (!active || controller.signal.aborted) return;
          setRemoteCandidates(verified);
          setRemoteLocation(locationQuery);
          setRemoteMode(mode);
          setRemoteMorningOption(morningOption);
          setRemotePrice(price);
          setRemoteCandidateFacts(factsById);
          setRemoteAreaUnavailable(false);
          setRemoteSearchState('ready');
        })
        .catch(() => {
          if (!active) return;
          setRemoteCandidates(null);
          setRemoteLocation('');
          setRemoteMode(null);
          setRemotePrice(null);
          setRemoteAreaUnavailable(false);
          setRemoteSearchState('error');
        })
        .finally(() => clearTimeout(deadline));
    }, 650);

    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(deadline);
      controller.abort();
    };
  }, [locationQuery, mode, morningOption, open, needsSupplementalSearch, restoredPlan, gpsLatitude, gpsLongitude, price]);

  useLayoutEffect(() => {
    if (!openRequest) return;
    if (initialMode) setMode(initialMode);
    setMorningOption(getDefaultPlannerMorningOption());
    if (initialLocation) setLocation(initialLocation);
    const restoredPrice = normalizePlannerPrice(initialPrice);
    if (restoredPrice) setPrice(restoredPrice);
    if (initialPlanIds) setShuffle(0);
    setOpen(true);
  }, [initialLocation, initialMode, initialPlanIds, initialPrice, openRequest]);

  return (
    <>
      <View style={styles.pullHandleMotion}>
        <Pressable
          accessibilityLabel="Open Panda Planner"
          accessibilityHint="Opens Panda's day and night planner"
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          hitSlop={8}
          testID="planner-pull-handle"
          onPress={() => setOpen(true)}
          style={({ pressed }) => [
            styles.pullHandle,
            { backgroundColor: colors.green900, borderColor: colors.goldLine },
            pressed && styles.pressed,
          ]}
        >
          <LinearGradient
            colors={[colors.green900, colors.green800]}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          />
          <View style={[styles.pullHandleAccent, { backgroundColor: colors.honey }]} />
          <MaterialCommunityIcons name="calendar-month-outline" size={12} color={colors.honey} />
          <Text style={[styles.pullHandleText, { color: colors.honeySoft }]}>Plan</Text>
          <Feather name="chevron-right" size={10} color={colors.honey} />
        </Pressable>
      </View>

      <Modal animationType="fade" onRequestClose={() => setOpen(false)} transparent visible={open}>
        <View style={styles.modalRoot}>
          <Pressable
            accessibilityLabel="Close planner"
            accessibilityRole="button"
            onPress={() => setOpen(false)}
            style={styles.scrim}
          />
          <View
            style={[
              styles.sheet,
              {
                backgroundColor: colors.mint100,
                borderColor: colors.goldLine,
                shadowColor: colors.green950,
                paddingBottom: Math.max(18, insets.bottom + 10),
              },
            ]}
          >
            <View style={[styles.grip, { backgroundColor: colors.goldLine }]} />
            <View style={styles.header}>
              <View style={styles.headingCopy}>
                <Text style={[styles.title, { color: colors.foreground }]}>{config.title}</Text>
                <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
                  Tap a stop · re-roll with Panda Shuffle
                </Text>
              </View>
              <Pressable
                accessibilityLabel="Close planner"
                accessibilityRole="button"
                onPress={() => setOpen(false)}
                style={[styles.closeButton, { backgroundColor: colors.secondary }]}
              >
                <Feather name="x" size={19} color={colors.foreground} />
              </Pressable>
            </View>

            <View style={[styles.modeRow, { backgroundColor: colors.secondary }]}>
              {(Object.keys(PLAN_MODES) as PlannerMode[]).map((item, index, items) => (
                <Fragment key={item}>
                  <Pressable
                    accessibilityRole="tab"
                    accessibilityState={{ selected: item === mode }}
                    onPress={() => {
                      if (item !== mode) resetRemoteSearch();
                      setMode(item);
                      setShuffle(0);
                    }}
                    style={[
                      styles.modeButton,
                      item === mode && { backgroundColor: colors.honey },
                    ]}
                  >
                    <Text style={[styles.modeText, { color: item === mode ? colors.honeyInk : colors.foreground }]}>
                      {PLAN_MODES[item].emoji} {item[0].toUpperCase() + item.slice(1)}
                    </Text>
                  </Pressable>
                  {index < items.length - 1 ? (
                    <View style={[styles.modeDivider, { backgroundColor: colors.border }]} />
                  ) : null}
                </Fragment>
              ))}
            </View>
            {mode === 'morning' ? (
              <View style={[styles.morningOptionRow, { backgroundColor: colors.secondary }]}>
                {([
                  { value: 'on-the-go', label: 'On the go', icon: 'coffee-outline' },
                  { value: 'proper-brekkie', label: 'Proper brekkie', icon: 'silverware-fork-knife' },
                ] as const).map((option) => (
                  <Pressable
                    key={option.value}
                    accessibilityLabel={`Morning plan: ${option.label}`}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: morningOption === option.value }}
                    onPress={() => {
                      if (option.value !== morningOption) resetRemoteSearch();
                      setMorningOption(option.value);
                      setShuffle(0);
                    }}
                    style={[
                      styles.morningOptionButton,
                      morningOption === option.value && { backgroundColor: colors.honey },
                    ]}
                    testID={`planner-morning-${option.value}`}
                  >
                    <MaterialCommunityIcons
                      name={option.icon}
                      size={15}
                      color={morningOption === option.value ? colors.honeyInk : colors.green700}
                    />
                    <Text style={[
                      styles.morningOptionText,
                      { color: morningOption === option.value ? colors.honeyInk : colors.foreground },
                    ]}>
                      {option.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            <View style={styles.filters}>
              <View style={[styles.locationField, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Ionicons name="location-outline" size={17} color={colors.green700} />
                <TextInput
                  accessibilityLabel="Planner location"
                  onChangeText={setLocation}
                  onFocus={() => {
                    setLocationFocused(true);
                    if (location === 'Current location') setLocation('');
                  }}
                  onSubmitEditing={() => {
                    Keyboard.dismiss();
                    setLocationFocused(false);
                  }}
                  placeholder="Current location or search area"
                  placeholderTextColor={colors.mutedForeground}
                  returnKeyType="search"
                  style={[styles.locationInput, { color: colors.foreground }]}
                  value={location}
                />
                {location.trim() && location !== 'Current location' ? (
                  <Pressable
                    accessibilityLabel="Clear planner location"
                    accessibilityRole="button"
                    onPress={() => setLocation('')}
                    style={styles.clearLocationButton}
                  >
                    <Ionicons name="close-circle" size={16} color={colors.mutedForeground} />
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityLabel="Use current location"
                  accessibilityRole="button"
                  onPress={() => setLocation('Current location')}
                  style={styles.locateButton}
                >
                  <MaterialCommunityIcons name="crosshairs-gps" size={18} color={colors.green700} />
                </Pressable>
              </View>
              <View style={styles.priceRow}>
                {PRICE_OPTIONS.map((option) => (
                  <Pressable
                    key={option}
                    accessibilityLabel={`Plan up to ${option}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: option === price }}
                    onPress={() => {
                      if (option !== price) resetRemoteSearch();
                      setPrice(option);
                      setShuffle(0);
                    }}
                    style={[
                      styles.priceButton,
                      { borderColor: colors.border },
                      option === price && { backgroundColor: colors.honey, borderColor: colors.goldLine },
                    ]}
                  >
                    <Text style={[styles.priceText, { color: option === price ? colors.honeyInk : colors.foreground }]}>
                      {option}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            {locationFocused && location.trim() && location !== 'Current location' ? (
              <View style={[styles.locationSuggestions, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.locationSuggestionsLabel, { color: colors.mutedForeground }]}>
                  SEARCH A CITY OR AREA
                </Text>
                <ScrollView
                  horizontal
                  keyboardShouldPersistTaps="handled"
                  showsHorizontalScrollIndicator={false}
                  style={styles.locationSuggestionRail}
                >
                  {locationSuggestions.length ? locationSuggestions.map((area) => (
                    <Pressable
                      key={area}
                      accessibilityLabel={`Use ${area} as planner location`}
                      accessibilityRole="button"
                      onPress={() => {
                        setLocation(area);
                        setLocationFocused(false);
                        Keyboard.dismiss();
                      }}
                      style={[styles.locationSuggestion, { backgroundColor: colors.card, borderColor: colors.border }]}
                    >
                      <Ionicons name="location-outline" size={13} color={colors.green700} />
                      <Text style={[styles.locationSuggestionText, { color: colors.foreground }]}>{area}</Text>
                    </Pressable>
                  )) : (
                    <Text style={[styles.noLocationSuggestion, { color: colors.mutedForeground }]}>
                      Type a city or area, then press search
                    </Text>
                  )}
                </ScrollView>
              </View>
            ) : null}

            <Text style={[styles.filterStatus, { color: colors.mutedForeground }]}>
              {displayedLocation}{!locationQuery ? ` · first stop max ${PLANNER_MAX_WALK_MINUTES}-minute verified walk` : ''} · Price level {price} · Opening hours do not filter results
              {remoteSearchState === 'loading' ? ' · Checking Discovery and nearby places…' : ''}
              {remoteSearchState === 'ready' ? locationQuery ? ' · Live Google Places results' : ' · Discovery + nearby results' : ''}
              {remoteSearchState === 'idle' && !locationQuery && liveVenues.length ? ' · Discovery results' : ''}
              {remoteSearchState === 'error'
                ? locationQuery || !liveVenues.length
                  ? ' · Live Google Places search unavailable'
                  : ' · Using Discovery results; live search unavailable'
                : ''}
            </Text>

            <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
              <View style={[styles.greeting, { backgroundColor: colors.card, borderLeftColor: colors.goldDeep }]}>
                <PandaLogo size={34} />
                <Text style={[styles.greetingText, { color: colors.foreground }]}>
                  {config.greetings[shuffle % config.greetings.length]}
                </Text>
              </View>

              {config.stops.map((stop, index) => {
                const venue = displayPlanSlots[index];
                const nextVenue = displayPlanSlots[index + 1];
                const routeOrigin = index > 0 ? displayPlanSlots[index - 1] : null;
                const plannedVenue = planSlots[index];
                const plannedOrigin = index > 0 ? planSlots[index - 1] : null;
                const routeCheckPending = Boolean(index > 0 && plannedVenue && plannedOrigin
                  && !selectPlannerLegCandidate(
                    [plannedVenue],
                    plannedOrigin,
                    routeMeasurements[plannedOrigin.id],
                  ).confirmed);
                const legSelection = venue && routeOrigin
                  ? selectPlannerLegCandidate([venue], routeOrigin, routeMeasurements[routeOrigin.id])
                  : null;
                const nextLegSelection = venue && nextVenue
                  ? selectPlannerLegCandidate([nextVenue], venue, routeMeasurements[venue.id])
                  : null;
                const isUberLeg = legSelection?.mode === 'driving';
                const isTransitLeg = legSelection?.mode === 'transit';
                const currentSlotStatus = index === 0 ? firstOriginWalkingStatus : undefined;
                const noReachableFirstStop = index === 0 && !venue && !locationQuery
                  && rejectedFirstStopIds.size > 0 && remoteSearchState === 'ready';
                const firstStopStatusMessage = index === 0 && !locationQuery && !restoredPlan && !venue;

                return (
                <View key={`${mode}-${stop.label}-${shuffle}`}>
                  <View style={styles.stopHeading}>
                    <View style={styles.stopBadge}>
                      <Text style={[styles.stopBadgeText, { color: colors.green800 }]}>
                        {stop.icon} {stop.displayLabel || stop.label}
                      </Text>
                    </View>
                    <Text style={[styles.slotTimeText, { color: colors.mutedForeground }]}>
                      {plannerSlotTimeLabel(mode, stop.label, morningOption)}
                    </Text>
                  </View>
                  {venue ? (
                    <>
                      <Pressable
                        accessibilityLabel={`Open ${venue.name}`}
                        accessibilityRole="button"
                        onPress={() => {
                          setOpen(false);
                          onOpenVenue(venue, { plan, mode, price, location });
                        }}
                        style={[styles.venueCard, { backgroundColor: colors.card, borderColor: colors.border }]}
                      >
                        <View style={[styles.photo, { backgroundColor: 'transparent' }]}>
                          <VenuePhoto
                            venue={venue}
                            venueId={venue.id}
                            venueName={venue.name}
                            height={88}
                            maxDimension={400}
                            prefetchAdjacentPhotos
                            showPagination={false}
                          />
                        </View>
                        <View style={styles.venueCopy}>
                          <Text numberOfLines={1} style={[styles.venueName, { color: colors.foreground }]}>
                            {venue.name}
                          </Text>
                          <Text numberOfLines={1} style={[styles.venueAddress, { color: colors.mutedForeground }]}>
                            {venue.fullAddress}
                          </Text>
                          <Text numberOfLines={1} style={[styles.venueMeta, { color: colors.green700 }]}>
                            {mode === 'morning'
                              ? venue.openNow ? 'Open now' : 'Check opening hours'
                              : `Planned ${plannerSlotTimeLabel(mode, stop.label, morningOption)}`}
                            {venue.rating ? ` · ★${venue.rating}` : ''}
                            {venue.ratingCount ? ` (${venue.ratingCount})` : ''}
                            {venue.price ? ` · ${venue.price}` : ''}
                            {venue.type ? ` · ${venue.type}` : ''}
                          </Text>
                          <Text style={[styles.googleSource, { color: colors.mutedForeground }]}>
                            {venue.sourceAttribution || 'Google'}
                          </Text>
                        </View>
                        <Feather name="chevron-right" size={19} color={colors.goldDeep} />
                      </Pressable>
                      <View style={styles.stopActions}>
                        <ReserveButton
                          venue={venue}
                          activitySurface="planner"
                          compact
                          onBeforeNavigate={() => setOpen(false)}
                          style={styles.plannerReserveButton}
                        />
                        <Pressable
                          accessibilityLabel={isUberLeg
                            ? `Get an Uber from ${routeOrigin?.name || 'the previous stop'} to ${venue.name}`
                            : isTransitLeg
                              ? `Get transit directions from ${routeOrigin?.name || 'the previous stop'} to ${venue.name}`
                              : `Walking directions to ${venue.name}`}
                          accessibilityRole="button"
                          onPress={() => isUberLeg && routeOrigin
                            ? void openUberForLeg(venue, routeOrigin)
                            : isTransitLeg && routeOrigin
                              ? void openTransitForLeg(venue, routeOrigin)
                              : (() => {
                                setOpen(false);
                                onOpenDirections(venue, { plan, mode, price, location });
                              })()}
                          style={styles.walkingLink}
                        >
                          {isUberLeg
                            ? <MaterialCommunityIcons name="taxi" size={17} color={colors.goldDeep} />
                            : isTransitLeg
                              ? <MaterialCommunityIcons name="bus" size={17} color={colors.goldDeep} />
                              : <Ionicons name="walk-outline" size={17} color={colors.goldDeep} />}
                          <Text style={[styles.walkingLinkText, { color: colors.goldDeep }]}>
                            {isUberLeg
                              ? `Uber · ~${legSelection?.durationMinutes ?? ''} min`
                              : isTransitLeg
                                ? `Transit · ~${legSelection?.durationMinutes ?? ''} min`
                                : 'Walking directions'}
                          </Text>
                        </Pressable>
                      </View>
                    </>
                  ) : (
                    <View style={[styles.emptySlot, { backgroundColor: colors.card, borderColor: colors.border }]}>
                      <Ionicons
                        name={remoteSearchState === 'loading' ? 'time-outline' : 'search-outline'}
                        size={20}
                        color={colors.green700}
                      />
                      <View style={styles.emptySlotCopy}>
                        <Text style={[styles.emptySlotTitle, { color: colors.foreground }]}>
                          {remoteSearchState === 'loading'
                            ? `Checking live ${stop.label.toLowerCase()} venues and prices…`
                            : routeCheckPending
                              ? 'Checking route to the nearest venue…'
                            : firstStopStatusMessage && currentSlotStatus === 'checking'
                              ? 'Checking walking time from your location…'
                              : firstStopStatusMessage && currentSlotStatus === 'unavailable'
                                ? 'Walking time could not be verified'
                                : firstStopStatusMessage && currentSlotStatus === 'limitReached'
                                  ? 'No verified venue within a 40-minute walk'
                                  : noReachableFirstStop
                                    ? 'No venue within a 40-minute walk'
                            : remoteSearchState === 'error'
                              ? remoteAreaUnavailable
                                ? 'Could not verify this area'
                                : 'Live venue and price checks unavailable'
                                  : index > 0
                                    ? `No nearby venue fits the ${PLANNER_LEG_MAX_WALK_MINUTES}-minute walk, ${PLANNER_LEG_MAX_TRANSIT_MINUTES}-minute transit or ${PLANNER_LEG_MAX_UBER_MINUTES}-minute Uber limit`
                                    : `No verified ${stop.label.toLowerCase()} venue within this budget`}
                        </Text>
                        <Text style={[styles.emptySlotBody, { color: colors.mutedForeground }]}>
                          {routeCheckPending
                            ? `Planner checks walking first, then transit, then Uber. The limits are ${PLANNER_LEG_MAX_WALK_MINUTES}, ${PLANNER_LEG_MAX_TRANSIT_MINUTES} and ${PLANNER_LEG_MAX_UBER_MINUTES} minutes.`
                          : firstStopStatusMessage && currentSlotStatus === 'checking'
                            ? 'Planner is checking the actual walking route before recommending this stop.'
                            : firstStopStatusMessage && currentSlotStatus === 'unavailable'
                              ? 'Planner will not present a current-location venue until its walking time can be verified. Try a neighbourhood search or shuffle.'
                              : currentSlotStatus === 'limitReached' || noReachableFirstStop
                                ? 'Planner checked nearby options and will not recommend a longer walk.'
                            : remoteAreaUnavailable
                            ? 'Try a nearby area or postcode. Planner will not substitute venues from somewhere else.'
                            : 'Panda checks ratings and listed prices. Opening hours do not remove venues; check the venue before you go. Unknown prices are not treated as affordable.'}
                        </Text>
                      </View>
                    </View>
                  )}
                  {venue && nextVenue ? (
                    <View style={styles.connector}>
                      <View style={[styles.connectorLine, { backgroundColor: colors.goldLine }]} />
                      <Text style={[styles.connectorText, { color: colors.foreground }]}>
                        ↓ {nextLegSelection?.mode === 'driving'
                          ? `Uber drive estimate · ~${nextLegSelection.durationMinutes} min`
                          : nextLegSelection?.mode === 'transit'
                            ? `Transit · ~${nextLegSelection.durationMinutes} min`
                            : `Verified walk · ${nextLegSelection?.durationMinutes ?? ''} min`}
                      </Text>
                    </View>
                  ) : null}
                </View>
                );
              })}

            </ScrollView>

            <View style={styles.actions}>
              <Pressable
                accessibilityLabel="Panda Shuffle"
                accessibilityRole="button"
                onPress={() => setShuffle((value) => value + 1)}
                style={[styles.shuffleButton, { backgroundColor: colors.honey }]}
              >
                <MaterialCommunityIcons name="shuffle-variant" size={19} color={colors.honeyInk} />
                <Text style={[styles.shuffleText, { color: colors.honeyInk }]}>Panda Shuffle</Text>
              </Pressable>
              <Pressable
                accessibilityLabel="View planner route for walking, transit and Uber"
                accessibilityRole="button"
                disabled={!plan.length}
                onPress={() => {
                  setOpen(false);
                  onOpenMap(plan, mode, { price, location });
                }}
                style={[styles.mapButton, { backgroundColor: colors.green800 }, !plan.length && styles.disabledButton]}
              >
                <Ionicons name="map-outline" size={17} color={colors.primaryForeground} />
                <Text style={[styles.mapText, { color: colors.primaryForeground }]}>View route</Text>
              </Pressable>
              <Pressable
                accessibilityLabel={displayPlanSlots[0] ? `Get an Uber from your location to ${displayPlanSlots[0].name}` : 'Uber to the first Planner stop'}
                accessibilityHint="Opens Uber with the first venue as your destination."
                accessibilityRole="button"
                disabled={!displayPlanSlots[0]}
                onPress={() => void openFirstStopInUber()}
                style={[styles.uberButton, { backgroundColor: colors.green800 }, !planSlots[0] && styles.disabledButton]}
              >
                <MaterialCommunityIcons name="taxi" size={19} color={colors.primaryForeground} />
                <Text style={[styles.uberText, { color: colors.primaryForeground }]}>Uber</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  pullHandleMotion: {
    left: 0,
    position: 'absolute',
    top: '44%',
    zIndex: 32,
  },
  pullHandle: {
    alignItems: 'center',
    borderBottomRightRadius: 12,
    borderTopRightRadius: 12,
    borderWidth: 1,
    elevation: 12,
    height: 44,
    justifyContent: 'center',
    overflow: 'hidden',
    width: 30,
  },
  pullHandleAccent: {
    borderRadius: 2,
    height: 2,
    marginBottom: 2,
    width: 12,
  },
  pullHandleText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 7,
    letterSpacing: 0.2,
    marginTop: 0,
  },
  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(5, 26, 20, 0.48)' },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    maxHeight: '92%',
    paddingHorizontal: 16,
    paddingTop: 9,
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: -9 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
  },
  grip: { alignSelf: 'center', borderRadius: 999, height: 5, marginBottom: 11, width: 44 },
  header: { alignItems: 'center', flexDirection: 'row', marginBottom: 12 },
  headingCopy: { flex: 1 },
  title: { fontFamily: 'serif', fontSize: 25, fontWeight: '400', letterSpacing: -0.45 },
  subtitle: { fontFamily: 'Inter_500Medium', fontSize: 11, marginTop: 3 },
  closeButton: { alignItems: 'center', borderRadius: 999, height: 38, justifyContent: 'center', width: 38 },
  modeRow: { borderRadius: 15, flexDirection: 'row', padding: 4 },
  modeButton: { alignItems: 'center', borderRadius: 12, flex: 1, justifyContent: 'center', minHeight: 39 },
  modeDivider: { alignSelf: 'center', height: 22, width: StyleSheet.hairlineWidth },
  modeText: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  morningOptionRow: { borderRadius: 12, flexDirection: 'row', gap: 5, marginTop: 6, padding: 4 },
  morningOptionButton: { alignItems: 'center', borderRadius: 9, flex: 1, flexDirection: 'row', gap: 6, justifyContent: 'center', minHeight: 34 },
  morningOptionText: { fontFamily: 'Inter_700Bold', fontSize: 10 },
  filters: { alignItems: 'center', flexDirection: 'row', gap: 8, marginTop: 11 },
  locationField: { alignItems: 'center', borderRadius: 13, borderWidth: 1, flex: 1, flexDirection: 'row', height: 43, paddingLeft: 10 },
  locationInput: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 11, paddingHorizontal: 7, paddingVertical: 0 },
  clearLocationButton: { alignItems: 'center', height: 36, justifyContent: 'center', width: 25 },
  locateButton: { alignItems: 'center', height: 40, justifyContent: 'center', width: 34 },
  priceRow: { flexDirection: 'row', gap: 4 },
  priceButton: { alignItems: 'center', borderRadius: 10, borderWidth: 1, height: 39, justifyContent: 'center', width: 32 },
  priceText: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  filterStatus: { fontFamily: 'Inter_500Medium', fontSize: 10, marginBottom: 7, marginTop: 5 },
  locationSuggestions: { borderRadius: 13, borderWidth: 1, marginTop: 7, padding: 9 },
  locationSuggestionsLabel: { fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.8, marginBottom: 7 },
  locationSuggestionRail: { flexGrow: 0 },
  locationSuggestion: { alignItems: 'center', borderRadius: 999, borderWidth: 1, flexDirection: 'row', gap: 4, marginRight: 6, paddingHorizontal: 10, paddingVertical: 7 },
  locationSuggestionText: { fontFamily: 'Inter_600SemiBold', fontSize: 10 },
  noLocationSuggestion: { fontFamily: 'Inter_500Medium', fontSize: 10, paddingVertical: 6 },
  scrollContent: { paddingBottom: 12 },
  greeting: { alignItems: 'center', borderLeftWidth: 3, borderRadius: 15, flexDirection: 'row', gap: 10, marginBottom: 13, padding: 11 },
  greetingText: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 12, lineHeight: 17 },
  emptyLocation: { alignItems: 'center', borderRadius: 16, borderWidth: 1, marginTop: 4, paddingHorizontal: 18, paddingVertical: 24 },
  emptyLocationTitle: { fontFamily: 'Inter_700Bold', fontSize: 14, marginTop: 8, textAlign: 'center' },
  emptyLocationBody: { fontFamily: 'Inter_500Medium', fontSize: 11, lineHeight: 16, marginTop: 6, textAlign: 'center' },
  emptySlot: { alignItems: 'center', borderRadius: 16, borderWidth: 1, flexDirection: 'row', gap: 10, minHeight: 76, padding: 13 },
  emptySlotCopy: { flex: 1 },
  emptySlotTitle: { fontFamily: 'Inter_700Bold', fontSize: 12, lineHeight: 17 },
  emptySlotBody: { fontFamily: 'Inter_500Medium', fontSize: 10, lineHeight: 15, marginTop: 4 },
  stopHeading: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  stopBadge: { alignSelf: 'flex-start', marginBottom: 5, marginLeft: 5, paddingVertical: 2 },
  stopBadgeText: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  slotTimeText: { fontFamily: 'Inter_600SemiBold', fontSize: 10, marginBottom: 4, marginRight: 5 },
  venueCard: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    minHeight: 94,
    overflow: 'hidden',
    padding: 6,
  },
  photo: { borderRadius: 13, height: 82, overflow: 'hidden', width: 88 },
  venueCopy: { flex: 1, marginLeft: 10, minWidth: 0 },
  venueName: { fontFamily: 'Inter_700Bold', fontSize: 14 },
  venueAddress: { fontFamily: 'Inter_500Medium', fontSize: 10, marginTop: 4 },
  venueMeta: { fontFamily: 'Inter_600SemiBold', fontSize: 10, marginTop: 7 },
  googleSource: { fontFamily: 'Inter_500Medium', fontSize: 9, marginTop: 3 },
  stopActions: { alignItems: 'center', flexDirection: 'row', gap: 8, justifyContent: 'space-between', marginTop: 6 },
  plannerReserveButton: { height: 28, marginTop: 0, minHeight: 28, paddingHorizontal: 7 },
  walkingLink: { alignItems: 'center', flexDirection: 'row', gap: 5, paddingHorizontal: 7, paddingVertical: 7 },
  walkingLinkText: { fontFamily: 'Inter_700Bold', fontSize: 10 },
  connector: { alignItems: 'center', flexDirection: 'row', marginBottom: 8, marginTop: -2, paddingHorizontal: 20 },
  connectorLine: { height: 1, marginRight: 8, width: 19 },
  connectorText: { fontFamily: 'Inter_600SemiBold', fontSize: 9 },
  actions: { flexDirection: 'row', gap: 9, paddingTop: 9 },
  shuffleButton: { alignItems: 'center', borderRadius: 14, flex: 1.1, flexDirection: 'row', gap: 5, justifyContent: 'center', minHeight: 48 },
  shuffleText: { fontFamily: 'Inter_700Bold', fontSize: 10 },
  mapButton: { alignItems: 'center', borderRadius: 14, flex: 1, flexDirection: 'row', gap: 5, justifyContent: 'center', minHeight: 48 },
  mapText: { fontFamily: 'Inter_700Bold', fontSize: 10 },
  uberButton: { alignItems: 'center', borderRadius: 14, flex: 0.78, flexDirection: 'row', gap: 5, justifyContent: 'center', minHeight: 48 },
  uberText: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  disabledButton: { opacity: 0.45 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.96 }] },
});