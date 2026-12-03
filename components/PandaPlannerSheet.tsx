import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import PlannerReservationModal from '@/components/PlannerReservationModal';
import PlannerRouteCard from '@/components/PlannerRouteCard';
import { VenuePhoto } from '@/components/VenuePhoto';
import { PANDA_RUNTIME_API } from '@/constants/services';
import { getPandaTimeMode } from '@/constants/panda-time';
import { useLiveVenues } from '@/context/live-venues';
import { classifyGooglePlace, type DiscoveryCategory } from '@/data/venue-categories';
import type { Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import { restorePlannerSnapshot } from '@/utils/planner-snapshot';
import { hasVerifiedPlannerFacts } from '@/utils/planner-candidates';
import { mergePlannerVenueSources, plannerCandidateFactsFromDiscovery, type PlannerCandidateFacts } from '@/utils/planner-discovery-pool';
import { getDefaultPlannerMorningOption, plannerDistanceMeters, plannerLocationQuery, plannerShuffleCandidate, plannerVenueMatchesArea, plannerVenueMatchesStop, sortPlannerCandidates, type PlannerMorningOption } from '@/utils/planner-rules';
import { plannerSearchRequestUrl } from '@/utils/planner-live-search';
import {
  createPlannerLocationSessionToken,
  parsePlannerLocationSelection,
  parsePlannerLocationSuggestions,
  plannerLocationRequestUrl,
  type PlannerLocationSelection,
  type PlannerLocationSuggestion,
} from '@/utils/planner-location-search';
import { buildPlannerUberLink } from '@/utils/planner-uber-link';
import { savePlannerReturnContext, takePlannerReturnContext } from '@/utils/planner-return-context';
import { estimatePlannerWalkingMinutes, loadPlannerRouteMatrix, PLANNER_LEG_MAX_WALK_MINUTES, PLANNER_WALKING_RADIUS_METERS, type PlannerLegOptions, type PlannerRouteOrigin } from '@/utils/planner-route-matrix';
import { plannerSlotTimeLabel, type PlannerOpeningPeriod } from '@/utils/planner-schedule';

const plannerLegRouteCache = new Map<string, { options: PlannerLegOptions; expires: number }>();
const plannerReservationLinkCache = new Map<string, { url: string | null; expires: number }>();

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
  type?: string;
  category?: string;
  primaryType?: string;
  types?: string[];
  categories?: DiscoveryCategory[];
  plannerRoles?: string[];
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
  dineIn?: boolean | null;
  outdoorSeating?: boolean | null;
  goodForGroups?: boolean | null;
  phone?: string;
  neighborhood?: string;
  website?: string;
  menuLink?: string;
  mapsUri?: string;
  todayHours?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  directionsLink?: string;
  photoAttribution?: string;
  photoNames?: Array<{ name: string; attribution: string }>;
  photoName?: string;
  photoCount?: number;
  distanceMeters?: number;
};

function plannerLegKey(origin: PlannerRouteOrigin, destinationId: string) {
  const originKey = typeof origin === 'string'
    ? origin
    : `${origin.latitude.toFixed(4)},${origin.longitude.toFixed(4)}`;
  return `${originKey}|${destinationId}`;
}

function safePlannerReservationUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function parseInitialPlannerLocation(value?: string): PlannerLocationSelection | null {
  if (!value) return null;
  try {
    return parsePlannerLocationSelection({ location: JSON.parse(value) });
  } catch {
    return null;
  }
}

function parseInitialPlannerLocks(value?: string) {
  const result: Record<number, string> = {};
  for (const entry of String(value || '').split(',')) {
    const match = entry.match(/^(\d+):(.+)$/);
    if (!match) continue;
    try {
      result[Number(match[1])] = decodeURIComponent(match[2]);
    } catch {
      continue;
    }
  }
  return result;
}

const PLAN_MODES: Record<PlannerMode, { emoji: string; title: string; stops: PlannerStop[]; greetings: string[] }> = {
  morning: {
    emoji: '☀️',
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
    emoji: '🥂',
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
function normalizePlannerPrice(value?: string): (typeof PRICE_OPTIONS)[number] | null {
  if (value === '££££') return '£££';
  if (value === '£££' || value === '££' || value === '£') return value;
  return null;
}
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
  const type = result.type || result.category || result.primaryType || 'Venue';
  const openingHours = Array.isArray(result.openingHours)
    ? result.openingHours.filter((value): value is string => typeof value === 'string')
    : undefined;
  const classification = classifyGooglePlace({
    primaryType: result.primaryType,
    types: result.types,
    type,
    name: result.name,
  });
  const roleCategories: DiscoveryCategory[] = (result.plannerRoles || []).flatMap((role) => {
    if (role === 'coffee') return ['Coffee'];
    if (role === 'breakfast') return ['Breakfast', 'Brunch'];
    if (role === 'lunch') return ['Lunch'];
    if (role === 'dinner') return ['Dinner'];
    if (role === 'drinks') return ['Bar', 'Drinks', 'Pubs'];
    if (role === 'nightlife') return ['Nightlife', 'Bar', 'Drinks'];
    return [];
  });
  const discoveryCategories = [...new Set([
    ...classification.categories,
    ...categories,
    ...roleCategories,
  ])];
  const category = discoveryCategories.includes('Coffee')
    ? 'Coffee'
    : discoveryCategories.includes('Pubs')
      ? 'Pub'
      : discoveryCategories.some((tag) => ['Bar', 'Drinks', 'Nightlife'].includes(tag))
        ? 'Bar'
    : plannerCategory(type);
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
    type,
    distance: 'Live route',
    walkingTime: 'Directions available',
    rating: typeof result.rating === 'number' && Number.isFinite(result.rating) ? result.rating.toFixed(1) : '',
    ratingCount: typeof result.ratingCount === 'number' && Number.isFinite(result.ratingCount) ? result.ratingCount : 0,
    price: result.price ?? '',
    distanceMeters: typeof result.distanceMeters === 'number' && Number.isFinite(result.distanceMeters) ? result.distanceMeters : 0,
    description: result.fullAddress || result.address || type,
    hours: todayHours ?? result.todayHours ?? 'Live hours unavailable',
    openingHours,
    feature: type,
    fullAddress: result.fullAddress || result.address,
    latitude: result.lat ?? result.latitude ?? undefined,
    longitude: result.lng ?? result.longitude ?? undefined,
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
  locationQuery: string,
) {
  return sourceVenues.filter((venue) => {
    if (used.has(venue.id)) return false;
    if (!/^ChI[\w-]+$/.test(venue.id)
      || !Number.isFinite(venue.latitude) || !Number.isFinite(venue.longitude)) return false;
    const rating = Number(venue.rating);
    if (venue.rating && Number.isFinite(rating) && rating < 4) return false;
    if (!plannerVenueMatchesArea(venue, locationQuery)) return false;
    return plannerVenueMatchesStop(venue, mode, label, morningOption, candidateFacts[venue.id]);
  });
}

function getPlan(
  mode: PlannerMode,
  location: string,
  offset: number,
  currentLocationVenues: Venue[],
  currentLocationCoordinates: { latitude: number; longitude: number } | null,
  morningOption: PlannerMorningOption,
  candidateFacts: Record<string, PlannerCandidateFacts>,
  requestedArea: string | null = null,
  lockedStops: Record<number, Venue> = {},
  routeOptionsByLeg: Record<string, PlannerLegOptions | null> = {},
): Array<Venue | null> {
  const used = new Set<string>();
  const locationQuery = plannerLocationQuery(requestedArea === null ? location : requestedArea);
  const sourceVenues = locationQuery
    ? currentLocationVenues
    : currentLocationCoordinates
      ? currentLocationVenues.filter((venue) => !venue.id.startsWith('osm:') && venue.source !== 'openstreetmap')
      : [];
  const nearby = sourceVenues.filter((venue) => {
    const hasCoordinates = Number.isFinite(venue.latitude) && Number.isFinite(venue.longitude);
    const rating = Number(venue.rating);
    const ratingEligible = !venue.rating || !Number.isFinite(rating) || rating >= 4;
    return hasCoordinates && ratingEligible && plannerVenueMatchesArea(venue, locationQuery);
  });
  if (locationQuery && !nearby.length) return PLAN_MODES[mode].stops.map(() => null);

  const source = nearby;
  const selected: Array<Venue | null> = [];
  PLAN_MODES[mode].stops.forEach((stop, stopIndex) => {
    const previousVenue = stopIndex > 0 ? selected[stopIndex - 1] : null;
    const anchor = previousVenue ?? currentLocationCoordinates;
    const lockedVenue = lockedStops[stopIndex];
    const lockedCandidate = lockedVenue && eligiblePlannerStopCandidates(
      [lockedVenue],
      used,
      mode,
      stop.label,
      morningOption,
      candidateFacts,
      locationQuery,
    )[0];
    if (lockedCandidate) {
      used.add(lockedCandidate.id);
      selected.push(lockedCandidate);
      return;
    }
    const candidates = eligiblePlannerStopCandidates(
      source,
      used,
      mode,
      stop.label,
      morningOption,
      candidateFacts,
      locationQuery,
    ).filter((venue) => {
      let walkingMinutes: number | null | undefined;
      if (anchor && Number.isFinite(anchor.latitude) && Number.isFinite(anchor.longitude)) {
        const anchorCoordinates = { latitude: anchor.latitude!, longitude: anchor.longitude! };
        const distance = plannerDistanceMeters(anchorCoordinates, venue);
        const touchesLockedStop = Boolean(lockedStops[stopIndex - 1] || lockedStops[stopIndex + 1]);
        if (!Number.isFinite(distance) || (touchesLockedStop && distance > PLANNER_WALKING_RADIUS_METERS)) return false;
        const legKey = plannerLegKey(anchorCoordinates, venue.id);
        walkingMinutes = routeOptionsByLeg[legKey]?.walking;
      }
      const previousStopLocked = Boolean(lockedStops[stopIndex - 1]);
      if (previousStopLocked && typeof walkingMinutes === 'number' && walkingMinutes > PLANNER_LEG_MAX_WALK_MINUTES) return false;
      const nextLockedStop = lockedStops[stopIndex + 1];
      if (nextLockedStop) {
        const nextDistance = plannerDistanceMeters(venue, nextLockedStop);
        if (!Number.isFinite(nextDistance) || nextDistance > PLANNER_WALKING_RADIUS_METERS) return false;
        if (!Number.isFinite(venue.latitude) || !Number.isFinite(venue.longitude)) return false;
        const nextLegKey = plannerLegKey({ latitude: venue.latitude!, longitude: venue.longitude! }, nextLockedStop.id);
        const nextWalkingMinutes = routeOptionsByLeg[nextLegKey]?.walking;
        if (typeof nextWalkingMinutes === 'number' && nextWalkingMinutes > PLANNER_LEG_MAX_WALK_MINUTES) return false;
      }
      return true;
    });
    const sortedCandidates = sortPlannerCandidates(candidates, mode, stopIndex, anchor);
    const venue = plannerShuffleCandidate(sortedCandidates, offset + stopIndex);
    if (!venue) {
      selected.push(null);
      return;
    }
    used.add(venue.id);
    selected.push(venue);
  });
  return selected;
}

export function PandaPlannerSheet({
  initialLocation,
  initialMode,
  initialMorningOption,
  initialPlanIds,
  initialPlanVenues,
  initialLockedStops,
  initialLocationData,
  initialPrice,
  onOpenVenue,
  openRequest,
}: {
  initialLocation?: string;
  initialMode?: PlannerMode;
  initialMorningOption?: PlannerMorningOption;
  initialPlanIds?: string;
  initialPlanVenues?: string;
  initialLockedStops?: string;
  initialLocationData?: string;
  initialPrice?: string;
  onOpenVenue: (
    venue: Venue,
    context: { plan: Venue[]; mode: PlannerMode; morningOption: PlannerMorningOption; price: string; location: string; lockedStops: string; locationSelection: PlannerLocationSelection | null },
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
  const [morningOption, setMorningOption] = useState<PlannerMorningOption>(initialMorningOption ?? getDefaultPlannerMorningOption());
  const [location, setLocation] = useState(initialLocation || 'Current location');
  const [locationFocused, setLocationFocused] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<PlannerLocationSelection | null>(() => parseInitialPlannerLocation(initialLocationData));
  const [locationSessionToken, setLocationSessionToken] = useState(createPlannerLocationSessionToken);
  const [locationSuggestions, setLocationSuggestions] = useState<PlannerLocationSuggestion[]>([]);
  const [locationSearchState, setLocationSearchState] = useState<'idle' | 'loading' | 'error'>('idle');
  const locationDetailsController = useRef<AbortController | null>(null);
  const [lockedStopIds, setLockedStopIds] = useState<Record<number, string>>(() => parseInitialPlannerLocks(initialLockedStops));
  const [lockedStopVenues, setLockedStopVenues] = useState<Record<number, Venue>>({});
  const [uberTargetStopIndex, setUberTargetStopIndex] = useState<number | null>(null);
  const [uberEstimateRefresh, setUberEstimateRefresh] = useState(0);
  const [uberEstimate, setUberEstimate] = useState<{
    venueId: string;
    minutes: number | null;
    state: 'loading' | 'ready' | 'error' | 'location-unavailable';
  } | null>(null);
  const [routeCardOpen, setRouteCardOpen] = useState(false);
  const [reservationTarget, setReservationTarget] = useState<{ venue: Venue; url: string } | null>(null);
  const [shuffle, setShuffle] = useState(0);
  const [remoteCandidates, setRemoteCandidates] = useState<Venue[] | null>(null);
  const [remoteLocation, setRemoteLocation] = useState('');
  const [remoteMode, setRemoteMode] = useState<PlannerMode | null>(null);
  const [remoteMorningOption, setRemoteMorningOption] = useState<PlannerMorningOption | null>(null);
  const [remoteCandidateFacts, setRemoteCandidateFacts] = useState<Record<string, PlannerCandidateFacts>>({});
  const [remoteSearchState, setRemoteSearchState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [remoteSearchPartial, setRemoteSearchPartial] = useState(false);
  const [searchStage, setSearchStage] = useState<'near' | 'wide'>('near');
  const [remoteSearchStage, setRemoteSearchStage] = useState<'near' | 'wide' | null>(null);
  const [routeOptionsByLeg, setRouteOptionsByLeg] = useState<Record<string, PlannerLegOptions | null>>({});
  const [reservationUrls, setReservationUrls] = useState<Record<string, string | null>>({});
  const initialLocationResolveAttempted = useRef(false);
  const locationOriginCoordinates = useMemo(
    () => selectedLocation
      ? { latitude: selectedLocation.latitude, longitude: selectedLocation.longitude }
      : plannerLocationQuery(location) ? null : coordinates,
    [coordinates, location, selectedLocation],
  );
  const locationQuery = plannerLocationQuery(location);
  const locationKey = `${locationQuery}|${selectedLocation?.placeId || ''}|${locationOriginCoordinates?.latitude ?? ''},${locationOriginCoordinates?.longitude ?? ''}`;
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
  const lockedStops = useMemo(() => {
    const available = [
      ...Object.values(lockedStopVenues),
      ...(restorePlannerSnapshot(initialPlanVenues, initialPlanIds?.split(',').filter(Boolean) || []) || []),
      ...(remoteCandidates || []),
      ...liveVenues,
    ];
    const resolved: Record<number, Venue> = { ...lockedStopVenues };
    for (const [indexText, id] of Object.entries(lockedStopIds)) {
      const index = Number(indexText);
      if (!resolved[index]) {
        const venue = available.find((candidate) => candidate.id === id);
        if (venue) resolved[index] = venue;
      }
    }
    return resolved;
  }, [initialPlanIds, initialPlanVenues, liveVenues, lockedStopIds, lockedStopVenues, remoteCandidates]);
  const discoveryCandidateFacts = useMemo(
    () => Object.fromEntries(liveVenues
      .filter((venue) => venue && typeof venue.id === 'string')
      .map((venue) => [venue.id, plannerCandidateFactsFromDiscovery(venue)])),
    [liveVenues],
  );
  const localPlan = useMemo(
    () => restoredPlan ?? getPlan(
      mode, locationQuery || location, shuffle, locationQuery ? [] : liveVenues, locationOriginCoordinates,
      morningOption, discoveryCandidateFacts, locationQuery, lockedStops, routeOptionsByLeg,
    ),
    [discoveryCandidateFacts, liveVenues, location, locationOriginCoordinates, locationQuery, lockedStops, mode, morningOption, restoredPlan, routeOptionsByLeg, selectedLocation, shuffle],
  );
  const needsSupplementalSearch = !restoredPlan;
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
    () => remoteCandidates && remoteLocation === locationKey && remoteMode === mode && remoteMorningOption === morningOption
      ? getPlan(
        mode, locationQuery || 'Current location', shuffle, supplementalSourceVenues ?? remoteCandidates,
        locationOriginCoordinates, morningOption, supplementalCandidateFacts,
        locationQuery, lockedStops, routeOptionsByLeg,
      )
      : null,
    [locationOriginCoordinates, locationQuery, lockedStops, mode, morningOption, remoteCandidateFacts, remoteCandidates, remoteLocation, remoteMode, remoteMorningOption, routeOptionsByLeg, selectedLocation, shuffle, supplementalCandidateFacts, supplementalSourceVenues],
  );
  const proposedSlots = remotePlan && remoteLocation === locationKey && remoteMode === mode
      && remoteMorningOption === morningOption
    ? remotePlan
    : localPlan;
  const planSlots = proposedSlots;
  const displayPlanSlots = planSlots;
  const lockedUberTargets = Object.entries(lockedStops)
    .map(([indexText, venue]) => ({ stopIndex: Number(indexText), venue }))
    .filter(({ stopIndex, venue }) => Number.isInteger(stopIndex) && stopIndex >= 0 && Boolean(venue))
    .sort((first, second) => first.stopIndex - second.stopIndex);
  const effectiveUberStopIndex = uberTargetStopIndex != null && lockedStops[uberTargetStopIndex]
    ? uberTargetStopIndex
    : lockedUberTargets.at(-1)?.stopIndex ?? 0;
  const uberTargetVenue = lockedStops[effectiveUberStopIndex]
    ?? displayPlanSlots[effectiveUberStopIndex]
    ?? displayPlanSlots[0]
    ?? null;
  useEffect(() => {
    if (!open || restoredPlan || remoteSearchState !== 'ready'
      || remoteSearchStage !== 'near' || searchStage !== 'near') return;
    if (planSlots.some((venue) => !venue)) setSearchStage('wide');
  }, [open, planSlots, remoteSearchStage, remoteSearchState, restoredPlan, searchStage]);

  const routeLegs = useMemo(() => {
    const legs: Array<{ key: string; origin: PlannerRouteOrigin; destination: Venue }> = [];
    if (locationOriginCoordinates && planSlots[0]) {
      const destination = planSlots[0];
      legs.push({
        key: plannerLegKey(locationOriginCoordinates, destination.id),
        origin: locationOriginCoordinates,
        destination,
      });
    }
    for (let index = 1; index < planSlots.length; index += 1) {
      const originVenue = planSlots[index - 1];
      const destination = planSlots[index];
      if (!originVenue || !destination
        || !Number.isFinite(originVenue.latitude) || !Number.isFinite(originVenue.longitude)) continue;
      const origin = { latitude: originVenue.latitude!, longitude: originVenue.longitude! };
      legs.push({ key: plannerLegKey(origin, destination.id), origin, destination });
    }
    return legs;
  }, [locationOriginCoordinates, planSlots]);
  const routeLegsKey = routeLegs.map((leg) => leg.key).join('|');

  useEffect(() => {
    if (!open || !routeLegs.length) {
      setRouteOptionsByLeg({});
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    const cached = Object.fromEntries(routeLegs.flatMap((leg) => {
      const value = plannerLegRouteCache.get(leg.key);
      return value && value.expires > Date.now()
        ? [[leg.key, { walking: value.options.walking, transit: null, driving: null }]]
        : [];
    }));
    setRouteOptionsByLeg(cached);
    void Promise.all(routeLegs.map(async (leg) => {
      if (cached[leg.key]) return;
      let walking: number | null = null;
      try {
        const results = await loadPlannerRouteMatrix(
          PANDA_RUNTIME_API,
          leg.origin,
          [leg.destination.id],
          'walking',
          controller.signal,
        );
        walking = results[leg.destination.id] ?? null;
      } catch {
        if (!active) return;
      }
      if (!active) return;
      const options: PlannerLegOptions = { walking, transit: null, driving: null };
      const hasRoute = typeof walking === 'number' && Number.isFinite(walking);
      plannerLegRouteCache.set(leg.key, {
        options,
        expires: Date.now() + (hasRoute ? 3 * 60 * 60_000 : 60_000),
      });
      setRouteOptionsByLeg((current) => ({ ...current, [leg.key]: options }));
    })).finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [open, routeLegsKey]);

  const plan = displayPlanSlots.filter((venue): venue is Venue => Boolean(venue));

  const phoneLocationKey = coordinates
    ? `${coordinates.latitude.toFixed(5)},${coordinates.longitude.toFixed(5)}`
    : '';
  const phoneCoordinates = useMemo(
    () => coordinates
      ? { latitude: coordinates.latitude, longitude: coordinates.longitude }
      : null,
    [phoneLocationKey],
  );
  useEffect(() => {
    if ((!routeCardOpen && !uberEstimateRefresh) || !uberTargetVenue) return undefined;
    if (!phoneCoordinates) {
      setUberEstimate({ venueId: uberTargetVenue.id, minutes: null, state: 'location-unavailable' });
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setUberEstimate({ venueId: uberTargetVenue.id, minutes: null, state: 'loading' });
    void loadPlannerRouteMatrix(
      PANDA_RUNTIME_API,
      phoneCoordinates,
      [uberTargetVenue.id],
      'driving',
      controller.signal,
    ).then((results) => {
      if (!active || controller.signal.aborted) return;
      const minutes = results[uberTargetVenue.id] ?? null;
      setUberEstimate({
        venueId: uberTargetVenue.id,
        minutes,
        state: minutes == null ? 'error' : 'ready',
      });
    }).catch(() => {
      if (active && !controller.signal.aborted) {
        setUberEstimate({ venueId: uberTargetVenue.id, minutes: null, state: 'error' });
      }
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [phoneCoordinates, phoneLocationKey, routeCardOpen, uberEstimateRefresh, uberTargetVenue?.id]);

  useEffect(() => {
    if (!open) return undefined;
    const mealStops = planSlots.flatMap((venue, index) => (
      venue && ((mode === 'lunch' && index === 0) || (mode === 'night' && index === 0))
        ? [venue] : []
    ));
    if (!mealStops.length) return undefined;
    let active = true;
    const controllers: AbortController[] = [];
    const timeouts: ReturnType<typeof setTimeout>[] = [];
    void Promise.all(mealStops.map(async (venue) => {
      const cached = plannerReservationLinkCache.get(venue.id);
      if (cached && cached.expires > Date.now()) {
        setReservationUrls((current) => ({ ...current, [venue.id]: cached.url }));
        return;
      }
      const controller = new AbortController();
      controllers.push(controller);
      const timeout = setTimeout(() => controller.abort(), 8_000);
      timeouts.push(timeout);
      try {
        const response = await fetch(
          `${PANDA_RUNTIME_API}/api/partner/venues/${encodeURIComponent(venue.id)}/links?intent=reservation`,
          { signal: controller.signal, headers: { Accept: 'application/json' } },
        );
        const payload = response.ok ? await response.json() as { reservationUrl?: unknown } : null;
        if (!active || controller.signal.aborted) return;
        const url = safePlannerReservationUrl(payload?.reservationUrl);
        plannerReservationLinkCache.set(venue.id, { url, expires: Date.now() + 5 * 60_000 });
        setReservationUrls((current) => ({ ...current, [venue.id]: url }));
      } catch {
        if (!active || controller.signal.aborted) return;
        plannerReservationLinkCache.set(venue.id, { url: null, expires: Date.now() + 60_000 });
        setReservationUrls((current) => ({ ...current, [venue.id]: null }));
      } finally {
        clearTimeout(timeout);
      }
    }));
    return () => {
      active = false;
      timeouts.forEach(clearTimeout);
      controllers.forEach((controller) => controller.abort());
    };
  }, [mode, open, planSlots]);

  const openSelectedStopInUber = async () => {
    if (!uberTargetVenue) return;
    const url = buildPlannerUberLink(uberTargetVenue, phoneCoordinates);
    if (!url) {
      Alert.alert('Uber destination unavailable', 'This Planner stop does not have a usable address yet.');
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
  const serializedLockedStops = Object.entries(lockedStops)
    .map(([index, venue]) => `${index}:${encodeURIComponent(venue.id)}`)
    .join(',');
  const resetRemoteSearch = () => {
    setRemoteCandidates(null);
    setRemoteLocation('');
    setRemoteMode(null);
    setRemoteMorningOption(null);
    setRemoteSearchStage(null);
    setRemoteCandidateFacts({});
    setRemoteSearchState('idle');
    setRemoteSearchPartial(false);
    setSearchStage('near');
  };
  const clearLockedStops = () => {
    setLockedStopIds({});
    setLockedStopVenues({});
    setUberTargetStopIndex(null);
    setUberEstimate(null);
  };
  const resolveTypedLocation = async (value: string, afterResolved?: () => void) => {
    const query = plannerLocationQuery(value);
    const input = value.trim();
    if (query.length < 3) return false;
    locationDetailsController.current?.abort();
    setLocationFocused(false);
    Keyboard.dismiss();
    const controller = new AbortController();
    locationDetailsController.current = controller;
    const timeout = setTimeout(() => controller.abort(), 10_000);
    setLocationSearchState('loading');
    setLocationSuggestions([]);
    try {
      const response = await fetch(plannerLocationRequestUrl(PANDA_RUNTIME_API, {
        input,
        geocode: true,
        sessionToken: locationSessionToken,
      }), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error('Planner area could not be resolved');
      const selection = parsePlannerLocationSelection(await response.json());
      if (!selection) throw new Error('Google did not return area coordinates');
      setSelectedLocation(selection);
      setLocation(input);
      setLocationSuggestions([]);
      setLocationSearchState('idle');
      setLocationFocused(false);
      setLocationSessionToken(createPlannerLocationSessionToken());
      clearLockedStops();
      resetRemoteSearch();
      Keyboard.dismiss();
      afterResolved?.();
      return true;
    } catch {
      if (locationDetailsController.current === controller) setLocationSearchState('error');
      return false;
    } finally {
      clearTimeout(timeout);
      controller.abort();
      if (locationDetailsController.current === controller) locationDetailsController.current = null;
    }
  };
  const chooseLocationSuggestion = async (suggestion: PlannerLocationSuggestion) => {
    locationDetailsController.current?.abort();
    setLocationFocused(false);
    Keyboard.dismiss();
    setLocationSearchState('loading');
    const controller = new AbortController();
    locationDetailsController.current = controller;
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(plannerLocationRequestUrl(PANDA_RUNTIME_API, {
        placeId: suggestion.placeId,
        sessionToken: locationSessionToken,
        coordinates,
      }), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) throw new Error('Location details unavailable');
      const selection = parsePlannerLocationSelection(await response.json());
      if (!selection) throw new Error('Google place details were incomplete');
      setSelectedLocation(selection);
      setLocation(selection.name);
      setLocationSuggestions([]);
      setLocationSearchState('idle');
      setLocationFocused(false);
      setLocationSessionToken(createPlannerLocationSessionToken());
      clearLockedStops();
      resetRemoteSearch();
      Keyboard.dismiss();
    } catch {
      if (!controller.signal.aborted) setLocationSearchState('error');
    } finally {
      clearTimeout(timeout);
      controller.abort();
      if (locationDetailsController.current === controller) locationDetailsController.current = null;
    }
  };

  useEffect(() => {
    const input = location.trim();
    if (!open || !locationFocused || input.length < 3 || input === 'Current location') {
      setLocationSuggestions([]);
      if (!locationDetailsController.current) setLocationSearchState('idle');
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    setLocationSearchState('loading');
    const timer = setTimeout(() => {
      void fetch(plannerLocationRequestUrl(PANDA_RUNTIME_API, {
        input,
        sessionToken: locationSessionToken,
        coordinates,
      }), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      })
        .then(async (response) => {
          if (!response.ok) throw new Error('Location search unavailable');
          return parsePlannerLocationSuggestions(await response.json());
        })
        .then((suggestions) => {
          if (!active || controller.signal.aborted) return;
          setLocationSuggestions(suggestions);
          setLocationSearchState('idle');
        })
        .catch(() => {
          if (active && !controller.signal.aborted) {
            setLocationSuggestions([]);
            setLocationSearchState('error');
          }
        });
    }, 260);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [coordinates, location, locationFocused, locationSessionToken, open]);

  useEffect(() => {
    if (!open || initialLocationResolveAttempted.current || selectedLocation
      || !initialLocation || initialLocation === 'Current location') return;
    initialLocationResolveAttempted.current = true;
    void resolveTypedLocation(initialLocation);
  }, [initialLocation, open, selectedLocation]);

  useEffect(() => {
    if (!open || restoredPlan || !needsSupplementalSearch) {
      setRemoteSearchState('idle');
      if (!open) {
        setRemoteCandidates(null);
        setRemoteLocation('');
        setRemoteMode(null);
        setRemoteMorningOption(null);
        setRemoteSearchStage(null);
        setRemoteCandidateFacts({});
        setRemoteSearchState('idle');
      }
      return undefined;
    }
    if (locationQuery && !selectedLocation) {
      setRemoteSearchState('idle');
      return undefined;
    }
    if (needsSupplementalSearch && !locationQuery && !locationOriginCoordinates) {
      setRemoteSearchState('error');
      return undefined;
    }
    const matchingPool = Boolean(remoteCandidates && remoteLocation === locationKey
      && remoteMode === mode && remoteMorningOption === morningOption);
    if (matchingPool && remoteSearchStage === searchStage) return undefined;

    let active = true;
    const controller = new AbortController();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    setRemoteSearchState('loading');
    setRemoteSearchPartial(false);
    const timer = setTimeout(() => {
      deadline = setTimeout(() => {
        controller.abort();
        if (active) setRemoteSearchState('error');
      }, 15_000);
      const url = plannerSearchRequestUrl(PANDA_RUNTIME_API, {
        mode,
        area: locationQuery,
        coordinates: locationOriginCoordinates,
        morningOption,
        stage: searchStage,
      });
      void fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      })
        .then(async (response) => {
          if (!response.ok) throw new Error('Planner venue search failed');
          return response.json() as Promise<{ results?: PlannerSearchResult[]; partialResults?: boolean }>;
        })
        .then((payload) => {
          if (!active || controller.signal.aborted) return;
          const candidates = Array.isArray(payload.results)
            ? payload.results.filter((candidate) => candidate
              && typeof candidate.id === 'string'
              && typeof candidate.name === 'string'
              && typeof (candidate.type || candidate.category || candidate.primaryType) === 'string')
            : [];
          const factsById: Record<string, PlannerCandidateFacts> = {};
          for (const candidate of candidates) {
            factsById[candidate.id] = {
              servesBreakfast: candidate.servesBreakfast ?? candidate.plannerRoles?.includes('breakfast'),
              servesBrunch: candidate.servesBrunch ?? candidate.plannerRoles?.includes('breakfast'),
              servesLunch: candidate.servesLunch ?? candidate.plannerRoles?.includes('lunch'),
              servesDinner: candidate.servesDinner ?? candidate.plannerRoles?.includes('dinner'),
              servesCocktails: candidate.servesCocktails ?? candidate.plannerRoles?.includes('drinks'),
              dineIn: candidate.dineIn,
            };
          }
          const areaCandidates = candidates
            .map((candidate) => venueFromSearchResult(candidate, locationQuery))
            .filter((venue) => !locationQuery || plannerVenueMatchesArea(venue, locationQuery));
          const combinedCandidates = matchingPool && searchStage === 'wide'
            ? [...new Map([...(remoteCandidates || []), ...areaCandidates].map((venue) => [venue.id, venue])).values()]
            : areaCandidates;
          setRemoteCandidates(combinedCandidates);
          setRemoteLocation(locationKey);
          setRemoteMode(mode);
          setRemoteMorningOption(morningOption);
          setRemoteSearchStage(searchStage);
          setRemoteCandidateFacts(factsById);
          setRemoteSearchPartial(payload.partialResults === true);
          setRemoteSearchState('ready');
        })
        .catch(() => {
          if (!active) return;
          setRemoteSearchState('error');
        })
        .finally(() => clearTimeout(deadline));
    }, 200);

    return () => {
      active = false;
      clearTimeout(timer);
      clearTimeout(deadline);
      controller.abort();
    };
  }, [locationKey, locationQuery, mode, morningOption, open, needsSupplementalSearch, restoredPlan, locationOriginCoordinates, searchStage, remoteCandidates, remoteLocation, remoteMode, remoteMorningOption, remoteSearchStage, selectedLocation]);

  useLayoutEffect(() => {
    if (!openRequest) return;
    const returnContext = takePlannerReturnContext(String(initialPlanIds || ''));
    if (initialMode) setMode(initialMode);
    setMorningOption(returnContext?.morningOption ?? initialMorningOption ?? getDefaultPlannerMorningOption());
    if (initialLocation) setLocation(initialLocation);
    setSelectedLocation(returnContext?.locationSelection ?? parseInitialPlannerLocation(initialLocationData));
    setLockedStopIds(parseInitialPlannerLocks(returnContext?.lockedStops ?? initialLockedStops));
    setLockedStopVenues({});
    const restoredPrice = normalizePlannerPrice(initialPrice);
    if (restoredPrice) setPrice(restoredPrice);
    if (initialPlanIds) setShuffle(0);
    setOpen(true);
  }, [initialLocation, initialLocationData, initialLockedStops, initialMode, initialMorningOption, initialPlanIds, initialPrice, openRequest]);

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
                      clearLockedStops();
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
              <View style={[styles.morningOptions, { backgroundColor: colors.secondary }]}>
                {([
                  { value: 'on-the-go' as const, label: '☕  On the go' },
                  { value: 'proper-brekkie' as const, label: '🍳  Proper breakfast' },
                ]).map((option) => (
                  <Pressable
                    key={option.value}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: morningOption === option.value }}
                    testID={`planner-morning-option-${option.value}`}
                    onPress={() => {
                      if (option.value !== morningOption) resetRemoteSearch();
                      setMorningOption(option.value);
                      clearLockedStops();
                      setShuffle(0);
                    }}
                    style={[
                      styles.morningOptionButton,
                      morningOption === option.value && { backgroundColor: colors.honey },
                    ]}
                  >
                    <Text style={[
                      styles.morningOptionText,
                      { color: morningOption === option.value ? colors.honeyInk : colors.foreground },
                    ]}>{option.label}</Text>
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={styles.filters}>
              <View style={[styles.locationField, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Ionicons name="location-outline" size={17} color={colors.green700} />
                <TextInput
                  accessibilityLabel="Planner location"
                  onChangeText={(value) => {
                    locationDetailsController.current?.abort();
                    resetRemoteSearch();
                    setSelectedLocation(null);
                    setLocation(value);
                    clearLockedStops();
                  }}
                  onFocus={() => {
                    setLocationFocused(true);
                    if (location === 'Current location') setLocation('');
                  }}
                  onSubmitEditing={() => {
                    if (locationSuggestions[0]) {
                      void chooseLocationSuggestion(locationSuggestions[0]);
                      return;
                    }
                    void resolveTypedLocation(location);
                  }}
                  placeholder="Search an area or landmark"
                  placeholderTextColor={colors.mutedForeground}
                  returnKeyType="search"
                  style={[styles.locationInput, { color: colors.foreground }]}
                  value={location}
                />
                {location.trim() && location !== 'Current location' ? (
                  <Pressable
                    accessibilityLabel="Clear planner location"
                    accessibilityRole="button"
                    onPress={() => {
                      locationDetailsController.current?.abort();
                      resetRemoteSearch();
                      setSelectedLocation(null);
                      setLocation('');
                      setLocationFocused(false);
                      clearLockedStops();
                    }}
                    style={styles.clearLocationButton}
                  >
                    <Ionicons name="close-circle" size={16} color={colors.mutedForeground} />
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityLabel="Use current location"
                  accessibilityRole="button"
                  onPress={() => {
                    locationDetailsController.current?.abort();
                    resetRemoteSearch();
                    setSelectedLocation(null);
                    setLocation('Current location');
                    setLocationFocused(false);
                    setLocationSessionToken(createPlannerLocationSessionToken());
                    clearLockedStops();
                    Keyboard.dismiss();
                  }}
                  style={styles.locateButton}
                >
                  <MaterialCommunityIcons name="crosshairs-gps" size={18} color={colors.green700} />
                </Pressable>
              </View>
            </View>

            {locationFocused && location.trim() && location !== 'Current location' ? (
              <View style={[styles.locationSuggestions, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                <Text style={[styles.locationSuggestionsLabel, { color: colors.mutedForeground }]}>
                  SEARCH A PLACE OR AREA
                </Text>
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  style={styles.locationSuggestionList}
                >
                  {locationSearchState === 'loading' ? (
                    <View style={styles.locationSearchStatus}>
                      <ActivityIndicator size="small" color={colors.green700} />
                      <Text style={[styles.noLocationSuggestion, { color: colors.mutedForeground }]}>Searching Google Places…</Text>
                    </View>
                  ) : null}
                  {locationSuggestions.map((suggestion) => (
                    <Pressable
                      key={suggestion.placeId}
                      accessibilityLabel={`Use ${suggestion.description} as planner location`}
                      accessibilityRole="button"
                      onPress={() => void chooseLocationSuggestion(suggestion)}
                      style={[styles.locationSuggestion, { backgroundColor: colors.card, borderColor: colors.border }]}
                    >
                      <Ionicons name="location-outline" size={13} color={colors.green700} />
                      <View style={styles.locationSuggestionCopy}>
                        <Text numberOfLines={1} style={[styles.locationSuggestionText, { color: colors.foreground }]}>
                          {suggestion.primaryText}
                        </Text>
                        {suggestion.secondaryText ? (
                          <Text numberOfLines={1} style={[styles.locationSuggestionSecondary, { color: colors.mutedForeground }]}>
                            {suggestion.secondaryText}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  ))}
                  {location.trim().length >= 3 ? (
                    <Pressable
                      accessibilityLabel={`Search ${location.trim()} as a Planner area`}
                      accessibilityRole="button"
                      testID="planner-search-typed-area"
                      onPress={() => void resolveTypedLocation(location)}
                      style={[styles.locationSuggestion, { backgroundColor: colors.card, borderColor: colors.border }]}
                    >
                      <Ionicons name="search-outline" size={13} color={colors.green700} />
                      <View style={styles.locationSuggestionCopy}>
                        <Text numberOfLines={1} style={[styles.locationSuggestionText, { color: colors.foreground }]}>
                          Search “{location.trim()}” as an area
                        </Text>
                        <Text numberOfLines={1} style={[styles.locationSuggestionSecondary, { color: colors.mutedForeground }]}>
                          Google will set the exact search coordinates
                        </Text>
                      </View>
                    </Pressable>
                  ) : null}
                  {locationSearchState === 'error' ? (
                    <Text style={[styles.noLocationSuggestion, { color: colors.mutedForeground }]}>Google couldn’t resolve that area. Check the spelling or choose a Google result.</Text>
                  ) : null}
                  {!locationSearchState && !locationSuggestions.length && location.trim().length < 3 ? (
                    <Text style={[styles.noLocationSuggestion, { color: colors.mutedForeground }]}>Type at least 3 characters.</Text>
                  ) : null}
                  <Text style={[styles.googleAttribution, { color: colors.mutedForeground }]}>Powered by Google</Text>
                </ScrollView>
              </View>
            ) : null}

            <Text style={[styles.filterStatus, { color: colors.mutedForeground }]}>
              {displayedLocation} · All price levels, including unpriced · 25-minute walk between stops
              {locationQuery && !selectedLocation
                ? ' · Select a Google result or search this area to set its coordinates'
                : ''}
              {locationSearchState === 'loading' && !locationFocused ? ' · Resolving location…' : ''}
              {locationSearchState === 'error' && !locationFocused ? ' · Could not resolve this area; try a Google suggestion' : ''}
              {remoteSearchState === 'loading' ? ` · Finding ${searchStage === 'wide' ? 'more ' : ''}Planner venues…` : ''}
              {remoteSearchState === 'ready' ? ' · Live Google Places results' : ''}
              {remoteSearchPartial ? ' · Some Google venue searches were unavailable; showing available results' : ''}
              {remoteSearchState === 'idle' && !locationQuery && liveVenues.length ? ' · Nearby venues' : ''}
              {remoteSearchState === 'error'
                ? locationQuery || !liveVenues.length
                  ? ' · Planner search unavailable'
                  : ' · Showing nearby venues; Planner search unavailable'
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
                const previousVenue = index > 0 ? displayPlanSlots[index - 1] : null;
                const routeOrigin = previousVenue || locationOriginCoordinates;
                const routeOriginCoordinates = routeOrigin
                  && Number.isFinite(routeOrigin.latitude) && Number.isFinite(routeOrigin.longitude)
                  ? { latitude: routeOrigin.latitude!, longitude: routeOrigin.longitude! }
                  : null;
                const legKey = venue && routeOriginCoordinates
                  ? plannerLegKey(routeOriginCoordinates, venue.id)
                  : null;
                const verifiedWalkingMinutes = legKey ? routeOptionsByLeg[legKey]?.walking : null;
                const walkingMinutes = verifiedWalkingMinutes
                  ?? (venue && routeOriginCoordinates
                    ? estimatePlannerWalkingMinutes(routeOriginCoordinates, venue)
                    : null);
                const walkingIsEstimated = verifiedWalkingMinutes == null && walkingMinutes != null;
                const nextLegKey = venue && nextVenue
                  && Number.isFinite(venue.latitude) && Number.isFinite(venue.longitude)
                  ? plannerLegKey({ latitude: venue.latitude!, longitude: venue.longitude! }, nextVenue.id)
                  : null;
                const verifiedNextWalkingMinutes = nextLegKey ? routeOptionsByLeg[nextLegKey]?.walking : null;
                const nextWalkingMinutes = verifiedNextWalkingMinutes
                  ?? (venue && nextVenue && Number.isFinite(venue.latitude) && Number.isFinite(venue.longitude)
                    ? estimatePlannerWalkingMinutes(
                      { latitude: venue.latitude!, longitude: venue.longitude! },
                      nextVenue,
                    )
                    : null);
                const nextWalkingIsEstimated = verifiedNextWalkingMinutes == null && nextWalkingMinutes != null;
                const isMealRestaurant = index === 0 && (mode === 'lunch' || mode === 'night');
                const reservationUrl = isMealRestaurant ? reservationUrls[venue?.id || ''] : null;
                const isLocked = Boolean(lockedStops[index]);

                return (
                <View key={`${mode}-${stop.label}-${shuffle}`} style={styles.timelineItem}>
                  <View style={styles.timelineRail}>
                    {index < config.stops.length - 1 ? (
                      <View style={[styles.timelineStem, { backgroundColor: colors.goldLine }]} />
                    ) : null}
                    <View style={[styles.timelineNode, { backgroundColor: colors.card, borderColor: colors.goldLine }]}>
                      <Text style={[styles.timelineNodeText, { color: colors.green800 }]}>
                        {String(index + 1).padStart(2, '0')}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.timelineMain}>
                    <View style={styles.stopHeading}>
                      <View style={styles.stopTitleCopy}>
                        <Text style={[styles.stopBadgeText, { color: colors.green800 }]}>
                          {stop.icon} STOP {String(index + 1).padStart(2, '0')} · {(stop.displayLabel || stop.label).toUpperCase()}
                        </Text>
                        <Text numberOfLines={1} style={[styles.stopNeighborhood, { color: colors.mutedForeground }]}>
                          {(venue?.neighborhood || displayedLocation || 'Nearby').toUpperCase()}
                        </Text>
                      </View>
                      <View style={[styles.slotTimePill, { backgroundColor: colors.card, borderColor: colors.border }]}>
                        <Text style={[styles.slotTimeText, { color: colors.green800 }]}>
                          {plannerSlotTimeLabel(mode, stop.label, morningOption)}
                        </Text>
                      </View>
                    </View>
                    {venue ? (
                      <View style={[styles.venueCardShell, { backgroundColor: colors.card, borderColor: colors.border }]}>
                        <Pressable
                          accessibilityLabel={`Open ${venue.name}`}
                          accessibilityRole="button"
                          onPress={() => {
                            savePlannerReturnContext({
                              planIds: plan.map((item) => item.id).join(','),
                              lockedStops: serializedLockedStops,
                              locationSelection: selectedLocation,
                              morningOption,
                            });
                            setOpen(false);
                            onOpenVenue(venue, {
                              plan,
                              mode,
                              morningOption,
                              price,
                              location,
                              lockedStops: serializedLockedStops,
                              locationSelection: selectedLocation,
                            });
                          }}
                          style={styles.compactVenueCard}
                        >
                          <View style={[styles.compactPhoto, { backgroundColor: colors.secondary }]}>
                            <VenuePhoto
                              venue={venue}
                              venueId={venue.id}
                              venueName={venue.name}
                              height={88}
                              maxDimension={320}
                              showPagination={false}
                            />
                          </View>
                          <View style={styles.compactVenueCopy}>
                            <Text numberOfLines={2} style={[styles.compactVenueName, { color: colors.foreground }]}>
                              {venue.name}
                            </Text>
                            <Text numberOfLines={2} style={[styles.compactVenueAddress, { color: colors.mutedForeground }]}>
                              {venue.fullAddress}
                            </Text>
                            <Text numberOfLines={1} style={[styles.compactVenueMeta, { color: colors.green700 }]}>
                              {venue.openNow ? 'Open now' : 'Check hours'}
                              {venue.rating ? ` · ★ ${Number(venue.rating).toFixed(1)}` : ''}
                              {venue.ratingCount ? ` (${venue.ratingCount.toLocaleString()})` : ''}
                              {venue.price ? ` · ${normalizePlannerPrice(venue.price) ?? venue.price}` : ''}
                            </Text>
                            <Text numberOfLines={1} style={[styles.googleSource, { color: colors.mutedForeground }]}>
                              {venue.sourceAttribution || 'Google'}
                            </Text>
                          </View>
                        </Pressable>
                        <View style={[styles.stopActions, { borderTopColor: colors.border }]}>
                          <View style={styles.compactActionsLeft}>
                            {isMealRestaurant && reservationUrl ? (
                              <Pressable
                                accessibilityLabel={`Quick Reserve at ${venue.name}`}
                                accessibilityRole="button"
                                testID={`planner-quick-reserve-${venue.id}`}
                                onPress={() => {
                                  setReservationTarget({ venue, url: reservationUrl });
                                  setOpen(false);
                                }}
                                style={[styles.quickReserveButton, { backgroundColor: colors.green800 }]}
                              >
                                <Ionicons name="calendar-outline" size={13} color={colors.primaryForeground} />
                                <Text style={[styles.quickReserveText, { color: colors.primaryForeground }]}>Quick Reserve</Text>
                              </Pressable>
                            ) : null}
                            <Pressable
                              accessibilityLabel={isLocked ? `Unlock ${venue.name} in the Planner` : `Lock ${venue.name} in the Planner`}
                              accessibilityRole="button"
                              accessibilityState={{ selected: isLocked }}
                              testID={`planner-stop-lock-${index + 1}`}
                              onPress={() => {
                                if (isLocked) {
                                  setLockedStopIds((current) => {
                                    const next = { ...current };
                                    delete next[index];
                                    return next;
                                  });
                                  setLockedStopVenues((current) => {
                                    const next = { ...current };
                                    delete next[index];
                                    return next;
                                  });
                                  if (uberTargetStopIndex === index) {
                                    setUberTargetStopIndex(null);
                                    setUberEstimate(null);
                                  }
                                } else {
                                  setLockedStopIds((current) => ({ ...current, [index]: venue.id }));
                                  setLockedStopVenues((current) => ({ ...current, [index]: venue }));
                                  setUberTargetStopIndex(index);
                                  setUberEstimateRefresh((value) => value + 1);
                                }
                              }}
                              style={[
                                styles.lockButton,
                                {
                                  backgroundColor: isLocked ? colors.honey : colors.secondary,
                                  borderColor: isLocked ? colors.goldLine : colors.border,
                                },
                              ]}
                            >
                              <Ionicons
                                name={isLocked ? 'lock-closed' : 'lock-open-outline'}
                                size={13}
                                color={isLocked ? colors.honeyInk : colors.green800}
                              />
                              <Text style={[styles.lockText, { color: isLocked ? colors.honeyInk : colors.green800 }]}>
                                {isLocked ? 'Locked' : 'Lock'}
                              </Text>
                            </Pressable>
                          </View>
                          <Pressable
                            accessibilityLabel={`View walking and transit estimates to ${venue.name}${typeof walkingMinutes === 'number' ? `, ${walkingIsEstimated ? 'approximately ' : ''}${Math.round(walkingMinutes)} minute walk` : ''}`}
                            accessibilityRole="button"
                            testID={`planner-stop-directions-${index + 1}`}
                            onPress={() => {
                              setOpen(false);
                              setRouteCardOpen(true);
                            }}
                            style={[styles.directionsButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                          >
                            <Text style={[styles.directionsText, { color: colors.green800 }]}>
                              {typeof walkingMinutes === 'number' && walkingMinutes > PLANNER_LEG_MAX_WALK_MINUTES
                                ? `${walkingIsEstimated ? '≈' : ''}Walk over 25 min · Options`
                                : typeof walkingMinutes === 'number'
                                  ? `${walkingIsEstimated ? '≈' : ''}${Math.round(walkingMinutes)} min · Directions`
                                  : 'Directions'}
                            </Text>
                          </Pressable>
                        </View>
                        {uberEstimate?.venueId === venue.id ? (
                          <View style={styles.uberEstimateInline}>
                            <MaterialCommunityIcons name="taxi" size={14} color={colors.green700} />
                            <Text style={[styles.uberEstimateInlineText, { color: colors.mutedForeground }]}>
                              {uberEstimate.state === 'loading'
                                ? 'Checking Uber drive time from your phone…'
                                : uberEstimate.state === 'location-unavailable'
                                  ? 'Enable phone location for an Uber estimate'
                                  : uberEstimate.state === 'ready' && uberEstimate.minutes != null
                                    ? `Uber to this locked stop · about ${uberEstimate.minutes} min drive`
                                    : 'Uber drive estimate unavailable; destination remains this locked stop'}
                            </Text>
                          </View>
                        ) : null}
                      </View>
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
                              ? `Searching live ${stop.label.toLowerCase()} venues…`
                              : remoteSearchState === 'error'
                                ? 'Planner search is unavailable'
                                : locationQuery && !selectedLocation
                                  ? 'Choose an area before searching'
                                  : `No ${stop.label.toLowerCase()} venue found yet`}
                          </Text>
                          <Text style={[styles.emptySlotBody, { color: colors.mutedForeground }]}>
                            {remoteSearchState === 'error'
                              ? 'Try Shuffle to retry. Planner route checks never block other venue cards.'
                              : locationQuery && !selectedLocation
                                ? 'Select a Google suggestion or tap “Search this area” to find venues around the typed location.'
                                : remoteSearchPartial
                                  ? 'Some Google venue categories could not load. Shuffle to retry; the results shown are still available.'
                                : 'Planner includes every price level, places without a listed price, and checks routes after showing cards.'}
                          </Text>
                        </View>
                      </View>
                    )}
                    {venue && nextVenue ? (
                      <View style={styles.connector}>
                        <View style={[styles.connectorLine, { backgroundColor: colors.goldLine }]} />
                        <View style={[styles.connectorPill, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                          <Text style={[styles.connectorText, { color: colors.foreground }]}>
                            {typeof nextWalkingMinutes === 'number'
                              ? `🚶 ${nextWalkingIsEstimated ? '≈' : ''}${Math.round(nextWalkingMinutes)} min ${nextWalkingIsEstimated ? 'estimate' : 'walk'}`
                              : '🚶 Checking walk'}
                          </Text>
                        </View>
                        <View style={[styles.connectorLine, { backgroundColor: colors.goldLine }]} />
                      </View>
                    ) : null}
                  </View>
                </View>
                );
              })}

            </ScrollView>

            <View style={styles.actions}>
              <Pressable
                accessibilityLabel="Panda Shuffle"
                accessibilityRole="button"
                onPress={() => {
                  if (locationQuery && !selectedLocation) {
                    void resolveTypedLocation(location);
                    return;
                  }
                  setShuffle((value) => value + 1);
                  if (searchStage === 'near' && shuffle >= 3) setSearchStage('wide');
                }}
                style={[styles.shuffleButton, { backgroundColor: colors.honey }]}
              >
                <MaterialCommunityIcons name="shuffle-variant" size={19} color={colors.honeyInk} />
                <Text style={[styles.shuffleText, { color: colors.honeyInk }]}>Panda Shuffle</Text>
              </Pressable>
              <Pressable
                accessibilityLabel="View Planner route and transport options"
                accessibilityRole="button"
                disabled={!plan.length}
                testID="planner-view-route"
                onPress={() => {
                  setOpen(false);
                  setRouteCardOpen(true);
                }}
                style={[styles.mapButton, { backgroundColor: colors.green800 }, !plan.length && styles.disabledButton]}
              >
                <Ionicons name="map-outline" size={17} color={colors.primaryForeground} />
                <Text style={[styles.mapText, { color: colors.primaryForeground }]}>View route</Text>
              </Pressable>
              <Pressable
                accessibilityLabel={uberTargetVenue ? `Get an Uber from your phone location to ${uberTargetVenue.name}` : 'Uber destination unavailable'}
                accessibilityHint={`Opens Uber to ${uberTargetVenue?.name || 'the Planner destination'} from your phone location.`}
                accessibilityRole="button"
                disabled={!uberTargetVenue}
                onPress={() => void openSelectedStopInUber()}
                style={[styles.uberButton, { backgroundColor: colors.green800 }, !uberTargetVenue && styles.disabledButton]}
              >
                <MaterialCommunityIcons name="taxi" size={19} color={colors.primaryForeground} />
                <Text style={[styles.uberText, { color: colors.primaryForeground }]}>Uber</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <PlannerRouteCard
        visible={routeCardOpen}
        plan={plan}
        locationOrigin={locationOriginCoordinates}
        phoneOrigin={phoneCoordinates}
        locationName={displayedLocation}
        initialOptions={routeOptionsByLeg}
        lockedTargets={lockedUberTargets}
        selectedUberStopIndex={effectiveUberStopIndex}
        uberTarget={uberTargetVenue}
        uberEstimate={uberEstimate}
        onSelectUberStop={setUberTargetStopIndex}
        onClose={() => {
          setRouteCardOpen(false);
          setOpen(true);
        }}
      />
      <PlannerReservationModal
        visible={Boolean(reservationTarget)}
        venue={reservationTarget?.venue ?? null}
        url={reservationTarget?.url ?? null}
        onClose={() => {
          setReservationTarget(null);
          setOpen(true);
        }}
      />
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
  header: { alignItems: 'center', flexDirection: 'row', marginBottom: 14, paddingTop: 2 },
  headingCopy: { flex: 1 },
  title: { fontFamily: 'serif', fontSize: 27, fontWeight: '400', letterSpacing: -0.65 },
  subtitle: { fontFamily: 'Inter_500Medium', fontSize: 11, letterSpacing: 0.15, marginTop: 4 },
  closeButton: { alignItems: 'center', borderRadius: 999, height: 38, justifyContent: 'center', width: 38 },
  modeRow: { borderRadius: 15, flexDirection: 'row', padding: 4 },
  modeButton: { alignItems: 'center', borderRadius: 12, flex: 1, justifyContent: 'center', minHeight: 42 },
  modeDivider: { alignSelf: 'center', height: 22, width: StyleSheet.hairlineWidth },
  modeText: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.1 },
  morningOptions: { borderRadius: 14, flexDirection: 'row', gap: 4, marginTop: 7, padding: 4 },
  morningOptionButton: { alignItems: 'center', borderRadius: 11, flex: 1, justifyContent: 'center', minHeight: 36, paddingHorizontal: 5 },
  morningOptionText: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.1 },
  filters: { alignItems: 'center', flexDirection: 'row', gap: 8, marginTop: 11 },
  locationField: { alignItems: 'center', borderRadius: 13, borderWidth: 1, flex: 1, flexDirection: 'row', height: 43, paddingLeft: 10 },
  locationInput: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 11, paddingHorizontal: 7, paddingVertical: 0 },
  clearLocationButton: { alignItems: 'center', height: 36, justifyContent: 'center', width: 25 },
  locateButton: { alignItems: 'center', height: 40, justifyContent: 'center', width: 34 },
  filterStatus: { fontFamily: 'Inter_500Medium', fontSize: 10, marginBottom: 7, marginTop: 5 },
  locationSuggestions: { borderRadius: 13, borderWidth: 1, marginTop: 7, padding: 9 },
  locationSuggestionsLabel: { fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.8, marginBottom: 7 },
  locationSuggestionList: { flexGrow: 0, gap: 5, maxHeight: 180 },
  locationSearchStatus: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  locationSuggestion: { alignItems: 'center', borderRadius: 11, borderWidth: 1, flexDirection: 'row', gap: 8, paddingHorizontal: 10, paddingVertical: 8 },
  locationSuggestionCopy: { flex: 1, minWidth: 0 },
  locationSuggestionText: { fontFamily: 'Inter_600SemiBold', fontSize: 10 },
  locationSuggestionSecondary: { fontFamily: 'Inter_500Medium', fontSize: 8, marginTop: 2 },
  noLocationSuggestion: { fontFamily: 'Inter_500Medium', fontSize: 10, paddingVertical: 6 },
  googleAttribution: { alignSelf: 'flex-end', fontFamily: 'Inter_500Medium', fontSize: 8, marginTop: 2 },
  scrollContent: { paddingBottom: 18, paddingTop: 2 },
  greeting: { alignItems: 'center', borderLeftWidth: 3, borderRadius: 15, flexDirection: 'row', gap: 10, marginBottom: 13, padding: 11 },
  greetingText: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 12, lineHeight: 17 },
  emptyLocation: { alignItems: 'center', borderRadius: 16, borderWidth: 1, marginTop: 4, paddingHorizontal: 18, paddingVertical: 24 },
  emptyLocationTitle: { fontFamily: 'Inter_700Bold', fontSize: 14, marginTop: 8, textAlign: 'center' },
  emptyLocationBody: { fontFamily: 'Inter_500Medium', fontSize: 11, lineHeight: 16, marginTop: 6, textAlign: 'center' },
  emptySlot: { alignItems: 'center', borderRadius: 16, borderWidth: 1, flexDirection: 'row', gap: 10, minHeight: 76, padding: 13 },
  emptySlotCopy: { flex: 1 },
  emptySlotTitle: { fontFamily: 'Inter_700Bold', fontSize: 12, lineHeight: 17 },
  emptySlotBody: { fontFamily: 'Inter_500Medium', fontSize: 10, lineHeight: 15, marginTop: 4 },
  timelineItem: { flexDirection: 'row', marginBottom: 8 },
  timelineRail: { alignItems: 'center', position: 'relative', width: 31 },
  timelineStem: { bottom: 0, position: 'absolute', top: 20, width: StyleSheet.hairlineWidth },
  timelineNode: { alignItems: 'center', borderRadius: 999, borderWidth: 1, height: 23, justifyContent: 'center', width: 23, zIndex: 1 },
  timelineNodeText: { fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.15 },
  timelineMain: { flex: 1, minWidth: 0 },
  stopHeading: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8, minHeight: 30 },
  stopTitleCopy: { flex: 1, minWidth: 0 },
  stopBadgeText: { fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.72 },
  stopNeighborhood: { fontFamily: 'Inter_500Medium', fontSize: 8, letterSpacing: 0.55, marginTop: 3 },
  slotTimePill: { borderRadius: 999, borderWidth: 1, marginLeft: 8, paddingHorizontal: 9, paddingVertical: 5 },
  slotTimeText: { fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.1 },
  venueCardShell: { borderRadius: 20, borderWidth: 1, overflow: 'hidden' },
  compactVenueCard: { alignItems: 'center', flexDirection: 'row', gap: 10, padding: 8 },
  compactPhoto: { borderRadius: 13, height: 88, overflow: 'hidden', width: 88 },
  compactVenueCopy: { flex: 1, minWidth: 0, paddingRight: 3 },
  compactVenueName: { fontFamily: 'Inter_700Bold', fontSize: 13, lineHeight: 17 },
  compactVenueAddress: { fontFamily: 'Inter_500Medium', fontSize: 9, lineHeight: 13, marginTop: 4 },
  compactVenueMeta: { fontFamily: 'Inter_600SemiBold', fontSize: 8, marginTop: 5 },
  googleSource: { fontFamily: 'Inter_500Medium', fontSize: 8, marginTop: 3 },
  stopActions: { alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 6, justifyContent: 'space-between', minHeight: 47, paddingHorizontal: 8, paddingVertical: 6 },
  compactActionsLeft: { alignItems: 'center', flexDirection: 'row', flex: 1, gap: 5, minWidth: 0 },
  quickReserveButton: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 4, height: 32, justifyContent: 'center', paddingHorizontal: 9 },
  quickReserveText: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.15 },
  lockButton: { alignItems: 'center', borderRadius: 999, borderWidth: 1, flexDirection: 'row', gap: 4, height: 32, justifyContent: 'center', paddingHorizontal: 8 },
  lockText: { fontFamily: 'Inter_700Bold', fontSize: 8 },
  directionsButton: { alignItems: 'center', borderRadius: 999, borderWidth: 1, justifyContent: 'center', minHeight: 32, paddingHorizontal: 9 },
  directionsText: { fontFamily: 'Inter_700Bold', fontSize: 8 },
  uberEstimateInline: { alignItems: 'center', flexDirection: 'row', gap: 6, paddingHorizontal: 10, paddingVertical: 7 },
  uberEstimateInlineText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 8, lineHeight: 12 },
  connector: { alignItems: 'center', flexDirection: 'row', gap: 7, marginBottom: 11, marginTop: 13, paddingHorizontal: 4 },
  connectorLine: { flex: 1, height: StyleSheet.hairlineWidth },
  connectorPill: { alignItems: 'center', borderRadius: 999, borderWidth: 1, paddingHorizontal: 11, paddingVertical: 6 },
  connectorText: { fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.2 },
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