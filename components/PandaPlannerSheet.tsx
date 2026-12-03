import { Feather, Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Fragment, useEffect, useLayoutEffect, useMemo, useState } from 'react';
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
import { PANDA_RUNTIME_API } from '@/constants/services';
import { getPandaTimeMode } from '@/constants/panda-time';
import { useLiveVenues } from '@/context/live-venues';
import { classifyGooglePlace, type DiscoveryCategory } from '@/data/venue-categories';
import type { Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import { restorePlannerSnapshot } from '@/utils/planner-snapshot';
import { hasVerifiedPlannerFacts } from '@/utils/planner-candidates';
import { mergePlannerVenueSources, plannerCandidateFactsFromDiscovery, type PlannerCandidateFacts } from '@/utils/planner-discovery-pool';
import { comparePlannerVenues, getDefaultPlannerMorningOption, plannerDistanceMeters, plannerLocationQuery, plannerPriceLevel, plannerShuffleCandidate, plannerVenueMatchesArea, plannerVenueMatchesStop, type PlannerMorningOption } from '@/utils/planner-rules';
import { plannerSearchRequestUrl } from '@/utils/planner-live-search';
import { buildPlannerUberLink } from '@/utils/planner-uber-link';
import { buildPlannerTransitLink } from '@/utils/planner-transit-link';
import { choosePlannerItineraryLegs, loadPlannerLegOptions, PLANNER_TOTAL_WALK_MAX_MINUTES, type PlannerLegOptions, type PlannerRouteOrigin } from '@/utils/planner-route-matrix';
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
    const anchor = previousVenue ?? (locationQuery ? null : currentLocationCoordinates);
    const candidates = eligiblePlannerStopCandidates(
      source,
      used,
      mode,
      stop.label,
      morningOption,
      candidateFacts,
      locationQuery,
    ).sort((first, second) => {
      const firstDistance = anchor
        ? plannerDistanceMeters(anchor, first)
        : Number.isFinite(first.distanceMeters) ? first.distanceMeters : Number.POSITIVE_INFINITY;
      const secondDistance = anchor
        ? plannerDistanceMeters(anchor, second)
        : Number.isFinite(second.distanceMeters) ? second.distanceMeters : Number.POSITIVE_INFINITY;
      if (mode === 'morning') {
        return firstDistance - secondDistance || comparePlannerVenues(first, second);
      }
      return plannerPriceLevel(second.price) - plannerPriceLevel(first.price)
        || comparePlannerVenues(first, second)
        || firstDistance - secondDistance;
    });
    const venue = plannerShuffleCandidate(candidates, offset + stopIndex);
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
  const [remoteCandidateFacts, setRemoteCandidateFacts] = useState<Record<string, PlannerCandidateFacts>>({});
  const [remoteSearchState, setRemoteSearchState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [searchStage, setSearchStage] = useState<'near' | 'wide'>('near');
  const [remoteSearchStage, setRemoteSearchStage] = useState<'near' | 'wide' | null>(null);
  const [routeOptionsByLeg, setRouteOptionsByLeg] = useState<Record<string, PlannerLegOptions | null>>({});
  const [reservationUrls, setReservationUrls] = useState<Record<string, string | null>>({});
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
  const discoveryCandidateFacts = useMemo(
    () => Object.fromEntries(liveVenues
      .filter((venue) => venue && typeof venue.id === 'string')
      .map((venue) => [venue.id, plannerCandidateFactsFromDiscovery(venue)])),
    [liveVenues],
  );
  const localPlan = useMemo(
    () => restoredPlan ?? getPlan(
      mode, locationQuery || location, shuffle, locationQuery ? [] : liveVenues, coordinates,
      morningOption, discoveryCandidateFacts, locationQuery,
    ),
    [coordinates, discoveryCandidateFacts, liveVenues, location, locationQuery, mode, morningOption, restoredPlan, shuffle],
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
    () => remoteCandidates && remoteMode === mode && remoteMorningOption === morningOption
      ? getPlan(
        mode, locationQuery || 'Current location', shuffle, supplementalSourceVenues ?? remoteCandidates,
        locationQuery ? null : coordinates, morningOption, supplementalCandidateFacts,
        remoteLocation,
      )
      : null,
    [coordinates, locationQuery, mode, morningOption, remoteCandidateFacts, remoteCandidates, remoteLocation, remoteMode, remoteMorningOption, shuffle, supplementalCandidateFacts, supplementalSourceVenues],
  );
  const proposedSlots = remotePlan && remoteLocation === locationQuery && remoteMode === mode
      && remoteMorningOption === morningOption
    ? remotePlan
    : localPlan;
  const planSlots = proposedSlots;
  const displayPlanSlots = planSlots;
  useEffect(() => {
    if (!open || restoredPlan || remoteSearchState !== 'ready'
      || remoteSearchStage !== 'near' || searchStage !== 'near') return;
    if (planSlots.some((venue) => !venue)) setSearchStage('wide');
  }, [open, planSlots, remoteSearchStage, remoteSearchState, restoredPlan, searchStage]);

  const routeLegs = useMemo(() => {
    const legs: Array<{ key: string; origin: PlannerRouteOrigin; destination: Venue }> = [];
    if (!locationQuery && coordinates && planSlots[0]) {
      const destination = planSlots[0];
      legs.push({
        key: plannerLegKey(coordinates, destination.id),
        origin: coordinates,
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
  }, [coordinates, locationQuery, planSlots]);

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
      return value && value.expires > Date.now() ? [[leg.key, value.options]] : [];
    }));
    setRouteOptionsByLeg(cached);
    void Promise.all(routeLegs.map(async (leg) => {
      if (cached[leg.key]) return;
      const options = await loadPlannerLegOptions(
        PANDA_RUNTIME_API,
        leg.origin,
        leg.destination.id,
        controller.signal,
      );
      if (!active) return;
      const hasRoute = Object.values(options).some((minutes) =>
        typeof minutes === 'number' && Number.isFinite(minutes),
      );
      plannerLegRouteCache.set(leg.key, {
        options,
        expires: Date.now() + (hasRoute ? 3 * 60 * 60_000 : 60_000),
      });
      setRouteOptionsByLeg((current) => ({ ...current, [leg.key]: options }));
    }));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [open, routeLegs]);

  const selectedRouteByLeg = useMemo(
    () => choosePlannerItineraryLegs(routeLegs.map((leg) => leg.key), routeOptionsByLeg),
    [routeLegs, routeOptionsByLeg],
  );
  const plan = displayPlanSlots.filter((venue): venue is Venue => Boolean(venue));
  const quickReserveVenue = mode === 'lunch' || mode === 'night' ? planSlots[0] : null;

  useEffect(() => {
    if (!open || !quickReserveVenue) return undefined;
    const cached = plannerReservationLinkCache.get(quickReserveVenue.id);
    if (cached && cached.expires > Date.now()) {
      setReservationUrls((current) => ({ ...current, [quickReserveVenue.id]: cached.url }));
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    const timeout = setTimeout(() => controller.abort(), 8_000);
    void fetch(
      `${PANDA_RUNTIME_API}/api/partner/venues/${encodeURIComponent(quickReserveVenue.id)}/links?intent=reservation`,
      { signal: controller.signal, headers: { Accept: 'application/json' } },
    )
      .then(async (response) => response.ok ? response.json() as Promise<{ reservationUrl?: unknown }> : null)
      .then((payload) => {
        if (!active || controller.signal.aborted) return;
        const url = safePlannerReservationUrl(payload?.reservationUrl);
        plannerReservationLinkCache.set(quickReserveVenue.id, { url, expires: Date.now() + 5 * 60_000 });
        setReservationUrls((current) => ({ ...current, [quickReserveVenue.id]: url }));
      })
      .catch(() => {
        if (!active || controller.signal.aborted) return;
        plannerReservationLinkCache.set(quickReserveVenue.id, { url: null, expires: Date.now() + 60_000 });
        setReservationUrls((current) => ({ ...current, [quickReserveVenue.id]: null }));
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [open, quickReserveVenue?.id]);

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
    setRemoteSearchStage(null);
    setRemoteCandidateFacts({});
    setRemoteSearchState('idle');
    setSearchStage('near');
  };
  const openUberForLeg = async (
    destination: Venue,
    origin: Pick<Venue, 'latitude' | 'longitude'> | { latitude: number; longitude: number },
  ) => {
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
  const openTransitForLeg = async (
    destination: Venue,
    origin: Pick<Venue, 'latitude' | 'longitude'> | { latitude: number; longitude: number },
  ) => {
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
    if (needsSupplementalSearch && !locationQuery && !coordinates) {
      setRemoteSearchState('error');
      return undefined;
    }
    const matchingPool = Boolean(remoteCandidates && remoteLocation === locationQuery
      && remoteMode === mode && remoteMorningOption === morningOption);
    if (matchingPool && remoteSearchStage === searchStage) return undefined;

    let active = true;
    const controller = new AbortController();
    let deadline: ReturnType<typeof setTimeout> | undefined;
    setRemoteSearchState('loading');
    const timer = setTimeout(() => {
      deadline = setTimeout(() => {
        controller.abort();
        if (active) setRemoteSearchState('error');
      }, 15_000);
      const url = plannerSearchRequestUrl(PANDA_RUNTIME_API, {
        mode,
        area: plannerLocationQuery(locationQuery),
        coordinates,
        morningOption,
        stage: searchStage,
      });
      void fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      })
        .then(async (response) => {
          if (!response.ok) throw new Error('Planner venue search failed');
          return response.json() as Promise<{ results?: PlannerSearchResult[] }>;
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
            };
          }
          const areaCandidates = candidates
            .map((candidate) => venueFromSearchResult(candidate, locationQuery))
            .filter((venue) => !locationQuery || plannerVenueMatchesArea(venue, locationQuery));
          const combinedCandidates = matchingPool && searchStage === 'wide'
            ? [...new Map([...(remoteCandidates || []), ...areaCandidates].map((venue) => [venue.id, venue])).values()]
            : areaCandidates;
          setRemoteCandidates(combinedCandidates);
          setRemoteLocation(locationQuery);
          setRemoteMode(mode);
          setRemoteMorningOption(morningOption);
          setRemoteSearchStage(searchStage);
          setRemoteCandidateFacts(factsById);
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
  }, [locationQuery, mode, morningOption, open, needsSupplementalSearch, restoredPlan, coordinates, searchStage, remoteCandidates, remoteLocation, remoteMode, remoteMorningOption, remoteSearchStage]);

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
              <View style={[styles.morningModeTag, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.morningModeTagText, { color: colors.green800 }]}>
                  {morningOption === 'proper-brekkie' ? '🥐 Proper breakfast' : '☕ On the go'}
                </Text>
              </View>
            ) : null}
            <View style={styles.filters}>
              <View style={[styles.locationField, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Ionicons name="location-outline" size={17} color={colors.green700} />
                <TextInput
                  accessibilityLabel="Planner location"
                  onChangeText={(value) => {
                    resetRemoteSearch();
                    setLocation(value);
                  }}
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
                        resetRemoteSearch();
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
              {displayedLocation} · All price levels, including unpriced · Walking capped at {PLANNER_TOTAL_WALK_MAX_MINUTES} minutes total
              {remoteSearchState === 'loading' ? ` · Finding ${searchStage === 'wide' ? 'more ' : ''}Planner venues…` : ''}
              {remoteSearchState === 'ready' ? ' · Live Google Places results' : ''}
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
                const routeOrigin = previousVenue || (!locationQuery ? coordinates : null);
                const routeOriginCoordinates = routeOrigin
                  && Number.isFinite(routeOrigin.latitude) && Number.isFinite(routeOrigin.longitude)
                  ? { latitude: routeOrigin.latitude!, longitude: routeOrigin.longitude! }
                  : null;
                const legKey = venue && routeOriginCoordinates
                  ? plannerLegKey(routeOriginCoordinates, venue.id)
                  : null;
                const legSelection = legKey ? selectedRouteByLeg[legKey] : null;
                const nextLegKey = venue && nextVenue
                  && Number.isFinite(venue.latitude) && Number.isFinite(venue.longitude)
                  ? plannerLegKey({ latitude: venue.latitude!, longitude: venue.longitude! }, nextVenue.id)
                  : null;
                const nextLegSelection = nextLegKey ? selectedRouteByLeg[nextLegKey] : null;
                const isUberLeg = legSelection?.mode === 'driving';
                const isTransitLeg = legSelection?.mode === 'transit';
                const isMealRestaurant = index === 0 && (mode === 'lunch' || mode === 'night');
                const reservationUrl = isMealRestaurant ? reservationUrls[venue?.id || ''] : null;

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
                            setOpen(false);
                            onOpenVenue(venue, { plan, mode, price, location });
                          }}
                          style={styles.venueCardPressable}
                        >
                          <View style={styles.heroPhoto}>
                            <VenuePhoto
                              venue={venue}
                              venueId={venue.id}
                              venueName={venue.name}
                              height={148}
                              maxDimension={400}
                              prefetchAdjacentPhotos
                              showPagination={false}
                            />
                            <LinearGradient
                              colors={['rgba(4, 31, 23, 0)', 'rgba(4, 31, 23, 0.78)']}
                              pointerEvents="none"
                              style={styles.heroScrim}
                            >
                              <View style={styles.heroLabels}>
                                <Text numberOfLines={1} style={styles.heroNeighborhood}>
                                  {(venue.neighborhood || 'LONDON').toUpperCase()}
                                </Text>
                                <View style={styles.heroFacts}>
                                  <Text numberOfLines={1} style={styles.heroFactText}>
                                    {(venue.type || stop.label).toUpperCase()}
                                  </Text>
                                  <Text style={styles.heroFactDivider}>·</Text>
                                  <Text style={styles.heroFactText}>
                                    {normalizePlannerPrice(venue.price) || 'PRICE UNLISTED'}
                                  </Text>
                                  <Text style={styles.heroFactDivider}>·</Text>
                                  <Text style={styles.heroFactText}>
                                    ⭐ {venue.rating && Number.isFinite(Number(venue.rating))
                                      ? Number(venue.rating).toFixed(1)
                                      : '—'}
                                  </Text>
                                </View>
                              </View>
                            </LinearGradient>
                            <View style={styles.heroArrow}>
                              <Feather name="arrow-up-right" size={16} color="#FFFFFF" />
                            </View>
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
                              {venue.ratingCount ? ` · ${venue.ratingCount.toLocaleString()} reviews` : ''}
                            </Text>
                            <Text style={[styles.googleSource, { color: colors.mutedForeground }]}>
                              {venue.sourceAttribution || 'Google'}
                            </Text>
                          </View>
                        </Pressable>
                        <View style={[styles.stopActions, { borderTopColor: colors.border }]}>
                          {isMealRestaurant
                            ? reservationUrl ? (
                              <Pressable
                                accessibilityLabel={`Quick Reserve at ${venue.name}`}
                                accessibilityRole="button"
                                testID={`planner-quick-reserve-${venue.id}`}
                                onPress={() => {
                                  void Linking.openURL(reservationUrl)
                                    .then(() => setOpen(false))
                                    .catch(() => Alert.alert(
                                      'Could not open reservation',
                                      'Please try the venue’s booking link again.',
                                    ));
                                }}
                                style={[styles.quickReserveButton, { backgroundColor: colors.green800 }]}
                              >
                                <Text style={[styles.quickReserveText, { color: colors.primaryForeground }]}>
                                  🎟️ Quick Reserve
                                </Text>
                              </Pressable>
                            ) : null
                            : (
                              <ReserveButton
                                venue={venue}
                                activitySurface="planner"
                                compact
                                onBeforeNavigate={() => setOpen(false)}
                                style={styles.plannerReserveButton}
                              />
                            )}
                          <Pressable
                            accessibilityLabel={isUberLeg
                              ? `Get an Uber to ${venue.name}`
                              : isTransitLeg
                                ? `Get transit directions to ${venue.name}`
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
                            style={[styles.walkingLink, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                          >
                            <Text style={[styles.walkingLinkText, { color: colors.goldDeep }]}>
                              {isUberLeg
                                ? `🖤 Uber · ~${legSelection?.durationMinutes ?? ''} min`
                                : isTransitLeg
                                  ? `🚇 Transit · ~${legSelection?.durationMinutes ?? ''} min`
                                  : legSelection?.mode === 'walking'
                                    ? `🚶 ${legSelection.durationMinutes ?? ''} min walk`
                                    : legSelection?.pending
                                      ? '🧭 Routes loading'
                                      : '📍 Directions'}
                            </Text>
                          </Pressable>
                        </View>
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
                                : `No ${stop.label.toLowerCase()} venue found yet`}
                          </Text>
                          <Text style={[styles.emptySlotBody, { color: colors.mutedForeground }]}>
                            {remoteSearchState === 'error'
                              ? 'Try Shuffle to retry. Planner route checks never block other venue cards.'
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
                            {nextLegSelection?.mode === 'driving'
                              ? `🖤 Uber · ${nextLegSelection.durationMinutes} min`
                              : nextLegSelection?.mode === 'transit'
                                ? `🚇 ${nextLegSelection.durationMinutes} min transit`
                                : nextLegSelection?.mode === 'walking'
                                  ? `🚶 ${nextLegSelection.durationMinutes} min walk`
                                  : nextLegSelection?.pending
                                    ? '🧭 Checking route options'
                                    : '📍 Route estimate unavailable'}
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
                  setShuffle((value) => value + 1);
                  if (searchStage === 'near' && shuffle >= 3) setSearchStage('wide');
                }}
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
  header: { alignItems: 'center', flexDirection: 'row', marginBottom: 14, paddingTop: 2 },
  headingCopy: { flex: 1 },
  title: { fontFamily: 'serif', fontSize: 27, fontWeight: '400', letterSpacing: -0.65 },
  subtitle: { fontFamily: 'Inter_500Medium', fontSize: 11, letterSpacing: 0.15, marginTop: 4 },
  closeButton: { alignItems: 'center', borderRadius: 999, height: 38, justifyContent: 'center', width: 38 },
  modeRow: { borderRadius: 15, flexDirection: 'row', padding: 4 },
  modeButton: { alignItems: 'center', borderRadius: 12, flex: 1, justifyContent: 'center', minHeight: 42 },
  modeDivider: { alignSelf: 'center', height: 22, width: StyleSheet.hairlineWidth },
  modeText: { fontFamily: 'Inter_700Bold', fontSize: 11, letterSpacing: 0.1 },
  morningModeTag: { alignSelf: 'flex-start', borderRadius: 999, marginLeft: 4, marginTop: 7, paddingHorizontal: 10, paddingVertical: 4 },
  morningModeTagText: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.35 },
  filters: { alignItems: 'center', flexDirection: 'row', gap: 8, marginTop: 11 },
  locationField: { alignItems: 'center', borderRadius: 13, borderWidth: 1, flex: 1, flexDirection: 'row', height: 43, paddingLeft: 10 },
  locationInput: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 11, paddingHorizontal: 7, paddingVertical: 0 },
  clearLocationButton: { alignItems: 'center', height: 36, justifyContent: 'center', width: 25 },
  locateButton: { alignItems: 'center', height: 40, justifyContent: 'center', width: 34 },
  filterStatus: { fontFamily: 'Inter_500Medium', fontSize: 10, marginBottom: 7, marginTop: 5 },
  locationSuggestions: { borderRadius: 13, borderWidth: 1, marginTop: 7, padding: 9 },
  locationSuggestionsLabel: { fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.8, marginBottom: 7 },
  locationSuggestionRail: { flexGrow: 0 },
  locationSuggestion: { alignItems: 'center', borderRadius: 999, borderWidth: 1, flexDirection: 'row', gap: 4, marginRight: 6, paddingHorizontal: 10, paddingVertical: 7 },
  locationSuggestionText: { fontFamily: 'Inter_600SemiBold', fontSize: 10 },
  noLocationSuggestion: { fontFamily: 'Inter_500Medium', fontSize: 10, paddingVertical: 6 },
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
  venueCardPressable: { overflow: 'hidden' },
  heroPhoto: { height: 148, overflow: 'hidden', position: 'relative', width: '100%' },
  heroScrim: { bottom: 0, height: 76, justifyContent: 'flex-end', left: 0, paddingHorizontal: 13, paddingVertical: 11, position: 'absolute', right: 0 },
  heroLabels: { gap: 4 },
  heroNeighborhood: { color: '#FFFFFF', fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 1.1 },
  heroFacts: { alignItems: 'center', flexDirection: 'row', gap: 5 },
  heroFactText: { color: '#FFFFFF', fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.42 },
  heroFactDivider: { color: 'rgba(255,255,255,0.72)', fontFamily: 'Inter_500Medium', fontSize: 10 },
  heroArrow: { alignItems: 'center', backgroundColor: 'rgba(7, 40, 30, 0.48)', borderRadius: 999, height: 30, justifyContent: 'center', position: 'absolute', right: 11, top: 11, width: 30 },
  venueCopy: { paddingHorizontal: 13, paddingTop: 12, paddingBottom: 11 },
  venueName: { fontFamily: 'Inter_700Bold', fontSize: 16, letterSpacing: -0.25 },
  venueAddress: { fontFamily: 'Inter_500Medium', fontSize: 10, marginTop: 4 },
  venueMeta: { fontFamily: 'Inter_600SemiBold', fontSize: 9, marginTop: 7 },
  googleSource: { fontFamily: 'Inter_500Medium', fontSize: 8, marginTop: 3 },
  stopActions: { alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', gap: 8, justifyContent: 'space-between', minHeight: 48, paddingHorizontal: 11, paddingVertical: 7 },
  plannerReserveButton: { height: 34, marginTop: 0, minHeight: 34, paddingHorizontal: 9 },
  quickReserveButton: { alignItems: 'center', borderRadius: 999, flexDirection: 'row', gap: 5, height: 34, justifyContent: 'center', paddingHorizontal: 12 },
  quickReserveText: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.15 },
  walkingLink: { alignItems: 'center', borderRadius: 999, borderWidth: 1, flexDirection: 'row', justifyContent: 'center', minHeight: 32, paddingHorizontal: 11, paddingVertical: 6 },
  walkingLinkText: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.1 },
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