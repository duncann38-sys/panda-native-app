import { Feather, Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { createElement, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { VenuePhoto } from '@/components/VenuePhoto';
import { ReserveButton } from '@/components/ReserveButton';
import NativeGoogleMap from '@/components/NativeGoogleMap';
import PandaRouteSheet, { type WalkingStep } from '@/components/PandaRouteSheet';
import { PANDA_RUNTIME_API } from '@/constants/services';
import { useLiveVenues } from '@/context/live-venues';
import { venues, type Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import { isGooglePlaceVenue } from '@/utils/google-place-eligibility';
import { mergeGoogleMapSearchResults, normalizeGoogleMapSearchVenue } from '@/utils/google-map-search';
import { findTflRouteDisruption } from '@/utils/tfl-disruptions';
import { describeTransitRouteChange } from '@/utils/route-watch';
import { recordVenueActivity } from '@/utils/record-venue-activity';
import { loadPlannerWalkingRoute, PLANNER_MAX_WALK_MINUTES, type PlannerWalkingLeg } from '@/utils/planner-walking-route';
import { buildPlannerTransitLink } from '@/utils/planner-transit-link';
import { decodeRoutePolyline, distanceBetweenCoordinates, distanceFromCoordinateToSegment } from '@/utils/route-geometry';

type Percentage = `${number}%`;

type TransitStep = {
  mode: 'WALK' | 'TRANSIT';
  instruction: string;
  durationMinutes: number;
  distanceMeters: number;
  lineName: string | null;
  headsign: string | null;
  departureStop: string | null;
  arrivalStop: string | null;
  departureTime?: string | null;
  arrivalTime?: string | null;
  liveDepartureTime?: string | null;
  liveUpdatedAt?: string | null;
  platform?: string | null;
  polyline?: string;
};

type TransitRouteContext = {
  originName: string;
  destinationName: string;
  originWalkMinutes: string;
  originWalkDistance: string;
  durationMinutes: string;
  distanceMeters: string;
  steps: TransitStep[];
  walkMinutes: string;
  walkDistance: string;
  originPolyline: string;
  polyline: string;
  destinationPolyline: string;
  updatedAt?: string;
};

const GOOGLE_MAP_CENTER = '51.49,-0.14';
const CARD_WIDTH = 292;
const RAIL_GAP = 12;
const TFL_TUBE_LINES = new Set([
  'bakerloo', 'central', 'circle', 'district', 'hammersmith city',
  'jubilee', 'metropolitan', 'northern', 'piccadilly', 'victoria', 'waterloo city',
]);

const markerLayout: Array<{ left: Percentage; top: Percentage; price: string }> = [
  { left: '15%', top: '27%', price: '£££' },
  { left: '30%', top: '20%', price: '££' },
  { left: '42%', top: '39%', price: '££' },
  { left: '57%', top: '24%', price: '£££' },
  { left: '73%', top: '18%', price: '££' },
  { left: '84%', top: '44%', price: '£' },
  { left: '64%', top: '54%', price: '££' },
  { left: '48%', top: '62%', price: '££' },
  { left: '31%', top: '70%', price: '££' },
  { left: '77%', top: '72%', price: '££' },
  { left: '17%', top: '80%', price: '££' },
  { left: '91%', top: '65%', price: '£££' },
];

function parseTransitSteps(value: string): TransitStep[] {
  if (!value) return [];

  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 24).flatMap((step) => {
      if (
        !step
        || typeof step !== 'object'
        || !('mode' in step)
        || !('instruction' in step)
        || !('durationMinutes' in step)
        || !('distanceMeters' in step)
        || (step.mode !== 'WALK' && step.mode !== 'TRANSIT')
        || typeof step.instruction !== 'string'
        || typeof step.durationMinutes !== 'number'
        || typeof step.distanceMeters !== 'number'
      ) {
        return [];
      }

      return [{
        mode: step.mode,
        instruction: step.instruction,
        durationMinutes: step.durationMinutes,
        distanceMeters: step.distanceMeters,
        lineName: 'lineName' in step && typeof step.lineName === 'string' ? step.lineName : null,
        headsign: 'headsign' in step && typeof step.headsign === 'string' ? step.headsign : null,
        departureStop:
          'departureStop' in step && typeof step.departureStop === 'string' ? step.departureStop : null,
        arrivalStop: 'arrivalStop' in step && typeof step.arrivalStop === 'string' ? step.arrivalStop : null,
        departureTime: 'departureTime' in step && typeof step.departureTime === 'string' ? step.departureTime : null,
        arrivalTime: 'arrivalTime' in step && typeof step.arrivalTime === 'string' ? step.arrivalTime : null,
        liveDepartureTime: 'liveDepartureTime' in step && typeof step.liveDepartureTime === 'string' ? step.liveDepartureTime : null,
        liveUpdatedAt: 'liveUpdatedAt' in step && typeof step.liveUpdatedAt === 'string' ? step.liveUpdatedAt : null,
        platform: 'departurePlatform' in step && typeof step.departurePlatform === 'string'
          ? step.departurePlatform : 'platform' in step && typeof step.platform === 'string' ? step.platform : null,
        polyline: 'polyline' in step && typeof step.polyline === 'string' ? step.polyline : undefined,
      }];
    });
  } catch {
    return [];
  }
}

function parsePlannerVenueData(value: string): Venue[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((venue): venue is Venue => (
      Boolean(venue)
      && typeof venue === 'object'
      && 'id' in venue
      && typeof venue.id === 'string'
      && 'name' in venue
      && typeof venue.name === 'string'
      && 'fullAddress' in venue
      && typeof venue.fullAddress === 'string'
    ));
  } catch {
    return [];
  }
}

function parseDirectionsVenueData(value: string): Venue | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    if (
      !parsed
      || typeof parsed !== 'object'
      || !('id' in parsed)
      || typeof parsed.id !== 'string'
      || !('name' in parsed)
      || typeof parsed.name !== 'string'
      || !('fullAddress' in parsed)
      || typeof parsed.fullAddress !== 'string'
    ) {
      return null;
    }
    return parsed as Venue;
  } catch {
    return null;
  }
}

function parseMapCoordinate(value: string): { latitude: number; longitude: number } | null {
  const parts = value.split(',');
  if (parts.length !== 2 || parts.some((part) => !part.trim())) return null;
  const latitude = Number(parts[0]);
  const longitude = Number(parts[1]);
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180
    ? { latitude, longitude }
    : null;
}

function parseWalkingSteps(value: unknown): WalkingStep[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 80).flatMap((step): WalkingStep[] => {
    if (!step || typeof step !== 'object') return [];
    const item = step as Partial<WalkingStep>;
    const end = item.endLocation;
    if (typeof item.instruction !== 'string' || !item.instruction.trim()
      || typeof item.distanceMeters !== 'number' || !Number.isFinite(item.distanceMeters)
      || typeof item.durationMinutes !== 'number' || !Number.isFinite(item.durationMinutes)
      || !end || typeof end.latitude !== 'number' || typeof end.longitude !== 'number'
      || !Number.isFinite(end.latitude) || !Number.isFinite(end.longitude)
      || Math.abs(end.latitude) > 90 || Math.abs(end.longitude) > 180) return [];
    return [{
      instruction: item.instruction.slice(0, 300),
      distanceMeters: Math.max(0, item.distanceMeters),
      durationMinutes: Math.max(0, item.durationMinutes),
      endLocation: { latitude: end.latitude, longitude: end.longitude },
    }];
  });
}

export default function MapScreen() {
  const colors = useColors();
  const router = useRouter();
  const { coordinates, liveArea, liveVenues, refreshLocation } = useLiveVenues();
  const {
    directionsVenueData,
    directionsVenueId,
    directionsReturn,
    returnTo,
    plannerIds,
    plannerVenues: plannerVenueData,
    plannerLocation,
    plannerMode,
    plannerPrice,
    transitOriginName,
    transitDestinationName,
    transitOriginCoordinates,
    transitDestinationCoordinates,
    transitOriginPolyline,
    transitPolyline,
    transitDestinationPolyline,
    transitOriginWalkMinutes,
    transitOriginWalkDistance,
    transitDurationMinutes,
    transitDistanceMeters,
    transitSteps,
    transitWalkMinutes,
    transitWalkDistance,
    transitUpdatedAt,
  } = useLocalSearchParams<{
    directionsVenueData?: string;
    directionsVenueId?: string;
    directionsReturn?: 'back' | 'map';
    returnTo?: 'panda-me' | 'map';
    plannerIds?: string;
    plannerVenues?: string;
    plannerLocation?: string;
    plannerMode?: string;
    plannerPrice?: string;
    transitOriginName?: string;
    transitDestinationName?: string;
    transitOriginCoordinates?: string;
    transitDestinationCoordinates?: string;
    transitOriginPolyline?: string;
    transitPolyline?: string;
    transitDestinationPolyline?: string;
    transitOriginWalkMinutes?: string;
    transitOriginWalkDistance?: string;
    transitDurationMinutes?: string;
    transitDistanceMeters?: string;
    transitSteps?: string;
    transitWalkMinutes?: string;
    transitWalkDistance?: string;
    transitUpdatedAt?: string;
  }>();
  const insets = useSafeAreaInsets();
  const railRef = useRef<ScrollView>(null);
  const dynamicPlannerVenues = useMemo(
    () => parsePlannerVenueData(String(plannerVenueData || '')),
    [plannerVenueData],
  );
  const dynamicDirectionsVenue = useMemo(
    () => parseDirectionsVenueData(String(directionsVenueData || '')),
    [directionsVenueData],
  );
  const plannerVenues = useMemo(() => {
    if (dynamicPlannerVenues.length) return dynamicPlannerVenues;
    const ids = String(plannerIds || '')
      .split(',')
      .filter(Boolean);
    return ids.map((id) => venues.find((venue) => venue.id === id)).filter((venue): venue is Venue => Boolean(venue));
  }, [dynamicPlannerVenues, plannerIds]);
  const plannerContextAvailable = plannerVenues.length > 0;
  const plannerActive = plannerContextAvailable && !directionsVenueId;
  const baseDiscoveryVenues = liveVenues;
  const discoveryVenues = useMemo(
    () => dynamicDirectionsVenue && !baseDiscoveryVenues.some((venue) => venue.id === dynamicDirectionsVenue.id)
      ? [dynamicDirectionsVenue, ...baseDiscoveryVenues]
      : baseDiscoveryVenues,
    [dynamicDirectionsVenue, baseDiscoveryVenues],
  );
  const baseMapVenues = plannerActive ? plannerVenues : discoveryVenues;
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [googleSearchVenues, setGoogleSearchVenues] = useState<Venue[]>([]);
  const [googleSearchLoading, setGoogleSearchLoading] = useState(false);
  const [googleSearchError, setGoogleSearchError] = useState<string | null>(null);
  const [googleSearchCompletedQuery, setGoogleSearchCompletedQuery] = useState('');
  const [searchSubmitPending, setSearchSubmitPending] = useState(false);
  const [selectedGoogleVenue, setSelectedGoogleVenue] = useState<Venue | null>(null);
  const mapVenues = useMemo(() => {
    if (plannerActive) return plannerVenues;
    const additions = searchFocused && searchQuery.trim()
      ? googleSearchVenues
      : selectedGoogleVenue ? [selectedGoogleVenue] : [];
    return mergeGoogleMapSearchResults(additions, baseMapVenues);
  }, [baseMapVenues, googleSearchVenues, plannerActive, plannerVenues, searchFocused, searchQuery, selectedGoogleVenue]);
  const [selectedIndex, setSelectedIndex] = useState(() => {
    const firstId = String(plannerIds || '').split(',')[0];
    const requestedVenueId = String(directionsVenueId || firstId);
    return Math.max(0, mapVenues.findIndex((venue) => venue.id === requestedVenueId));
  });
  const [resultsRailVisible, setResultsRailVisible] = useState(false);
  const [directionsVenue, setDirectionsVenue] = useState<Venue | null>(() =>
    dynamicDirectionsVenue
    ?? mapVenues.find((venue) => venue.id === String(directionsVenueId || ''))
    ?? null,
  );
  const [routeMode, setRouteMode] = useState<'walking' | 'transit'>(
    transitOriginName && transitDestinationName ? 'transit' : 'walking',
  );
  type WalkingRoute = { distanceMeters: number; durationMinutes: number; polyline?: string; steps?: WalkingStep[] };
  const [navigationActive, setNavigationActive] = useState(false);
  const [walkStartRequested, setWalkStartRequested] = useState(false);
  const [navigationStepIndex, setNavigationStepIndex] = useState(0);
  const [navigationError, setNavigationError] = useState<string | null>(null);
  const [navigationPosition, setNavigationPosition] = useState<{ latitude: number; longitude: number } | null>(null);
  const [navigationOrigin, setNavigationOrigin] = useState<{ latitude: number; longitude: number } | null>(null);
  const lastStepAdvanceAt = useRef(0);
  const lastStepAdvancePosition = useRef<{ latitude: number; longitude: number } | null>(null);
  const previousGpsFix = useRef<{ latitude: number; longitude: number } | null>(null);
  const [routeRetryKey, setRouteRetryKey] = useState(0);
  const [routeUpdateError, setRouteUpdateError] = useState<string | null>(null);
  const [freshTransit, setFreshTransit] = useState<{
    venueId: string;
    route: TransitRouteContext;
    stations: {
      origin: { name: string; coordinate: { latitude: number; longitude: number } };
      destination: { name: string; coordinate: { latitude: number; longitude: number } };
    };
  } | null>(null);
  const [transitRefreshing, setTransitRefreshing] = useState(false);
  const [transitError, setTransitError] = useState<string | null>(null);
  const [routeWatchEnabled, setRouteWatchEnabled] = useState(false);
  const [routeWatchStatus, setRouteWatchStatus] = useState<string | null>(null);
  const routeWatchEnabledRef = useRef(false);
  const routeWatchSnapshot = useRef<{ venueId: string; lines: string; durationMinutes: number } | null>(null);
  const routeWatchDisruption = useRef('');
  const [walkingRouteResult, setWalkingRouteResult] = useState<{
    key: string; route: WalkingRoute;
  } | null>(null);
  const walkingRouteCache = useRef(new Map<string, WalkingRoute>());
  const walkingOrigin = navigationOrigin ?? coordinates;
  const walkingRouteKey = directionsVenue && walkingOrigin && routeMode === 'walking'
    && directionsVenue.id.startsWith('ChIJ')
    ? `${directionsVenue.id}:${walkingOrigin.latitude.toFixed(4)}:${walkingOrigin.longitude.toFixed(4)}`
    : null;
  const walkingRoute = walkingRouteResult?.key === walkingRouteKey
    ? walkingRouteResult.route
    : navigationActive && directionsVenue && walkingRouteResult?.key.startsWith(`${directionsVenue.id}:`)
      ? walkingRouteResult.route
      : null;
  const plannerWalkingRouteOverLimit = Boolean(
    plannerContextAvailable
    && directionsVenue
    && walkingRouteResult?.key.startsWith(`${directionsVenue.id}:`)
    && walkingRouteResult.route.durationMinutes > PLANNER_MAX_WALK_MINUTES,
  );
  const selectedVenue = mapVenues[selectedIndex % mapVenues.length];
  const parsedTransitSteps = useMemo(
    () => parseTransitSteps(String(transitSteps || '')),
    [transitSteps],
  );
  const parameterTransitRoute: TransitRouteContext | null =
    transitOriginName && transitDestinationName
      && directionsVenue?.id === String(directionsVenueId || '')
      ? {
          originName: String(transitOriginName),
          destinationName: String(transitDestinationName),
          originWalkMinutes: String(transitOriginWalkMinutes || ''),
          originWalkDistance: String(transitOriginWalkDistance || ''),
          durationMinutes: String(transitDurationMinutes || ''),
          distanceMeters: String(transitDistanceMeters || ''),
          steps: parsedTransitSteps,
          walkMinutes: String(transitWalkMinutes || ''),
          walkDistance: String(transitWalkDistance || ''),
           originPolyline: String(transitOriginPolyline || ''),
           polyline: String(transitPolyline || ''),
           destinationPolyline: String(transitDestinationPolyline || ''),
           updatedAt: String(transitUpdatedAt || ''),
        }
      : null;
  const transitRoute = freshTransit && freshTransit.venueId === directionsVenue?.id
    ? freshTransit.route : parameterTransitRoute;
  const stationCoordinates = useMemo(() => {
    if (freshTransit && freshTransit.venueId === directionsVenue?.id) return freshTransit.stations;
    const origin = parseMapCoordinate(String(transitOriginCoordinates || ''));
    const destination = parseMapCoordinate(String(transitDestinationCoordinates || ''));
    return origin && destination && transitRoute
      ? {
          origin: { name: transitRoute.originName, coordinate: origin },
          destination: { name: transitRoute.destinationName, coordinate: destination },
        }
      : null;
  }, [freshTransit, directionsVenue?.id, transitOriginCoordinates, transitDestinationCoordinates,
    transitRoute?.originName, transitRoute?.destinationName]);
  const plannerWalkingKey = plannerActive
    ? plannerVenues.map((venue) => `${venue.id}:${venue.latitude},${venue.longitude}`).join('|')
    : '';
  const plannerWalkingCache = useRef(new Map<string, PlannerWalkingLeg[]>());
  const [plannerWalking, setPlannerWalking] = useState<{ key: string; legs: PlannerWalkingLeg[]; state: 'loading' | 'ready' | 'error' }>({ key: '', legs: [], state: 'loading' });
  useEffect(() => {
    if (!plannerWalkingKey) return;
    const cached = plannerWalkingCache.current.get(plannerWalkingKey);
    if (cached) {
      setPlannerWalking({ key: plannerWalkingKey, legs: cached, state: 'ready' });
      return;
    }
    const controller = new AbortController();
    let active = true;
    const deadline = setTimeout(() => controller.abort(), 12_000);
    setPlannerWalking({ key: plannerWalkingKey, legs: [], state: 'loading' });
    void loadPlannerWalkingRoute(plannerVenues, PANDA_RUNTIME_API, controller.signal)
      .then((legs) => {
        if (!active || controller.signal.aborted) return;
        if (plannerWalkingCache.current.size >= 20) plannerWalkingCache.current.clear();
        plannerWalkingCache.current.set(plannerWalkingKey, legs);
        setPlannerWalking({ key: plannerWalkingKey, legs, state: 'ready' });
      })
      .catch(() => {
        if (!active) return;
        // Preserve the numbered itinerary, never draw a guessed walking path.
        setPlannerWalking((current) => current.key === plannerWalkingKey ? { key: plannerWalkingKey, legs: [], state: 'error' } : current);
      })
      .finally(() => clearTimeout(deadline));
    return () => { active = false; clearTimeout(deadline); controller.abort(); };
  }, [plannerWalkingKey]);
  const plannerWalkingLegs = plannerWalking.key === plannerWalkingKey && plannerWalking.state === 'ready' ? plannerWalking.legs : [];
  const plannerOverLimitWalks = plannerWalkingLegs.filter((leg) => leg.overLimit).length;
  const routeSegments = useMemo(() => {
    if (!directionsVenue) {
      return plannerActive ? plannerWalkingLegs.filter((leg) => !leg.overLimit && Boolean(leg.encoded)) : [];
    }
    if (routeMode === 'walking') {
      return walkingRoute?.polyline
        && (!plannerContextAvailable || walkingRoute.durationMinutes <= PLANNER_MAX_WALK_MINUTES)
        ? [{ encoded: walkingRoute.polyline, mode: 'walking' as const }]
        : [];
    }
    if (!transitRoute) return [];
    const stepSegments = transitRoute.steps.flatMap((step) => step.polyline
      ? [{ encoded: step.polyline, mode: step.mode === 'TRANSIT' ? 'transit' as const : 'walking' as const }]
      : []);
    if (stepSegments.some((segment) => segment.mode === 'transit')) return stepSegments;
    return [
      { encoded: transitRoute.originPolyline, mode: 'walking' as const },
      { encoded: transitRoute.polyline, mode: 'transit' as const },
      { encoded: transitRoute.destinationPolyline, mode: 'walking' as const },
    ].filter((segment) => Boolean(segment.encoded));
  }, [directionsVenue?.id, routeMode, walkingRoute?.polyline, walkingRoute?.durationMinutes, plannerActive, plannerContextAvailable, plannerWalkingLegs,
    transitRoute?.originPolyline, transitRoute?.polyline, transitRoute?.destinationPolyline, transitRoute?.steps]);
  const hasMappedRoute = Platform.OS !== 'web'
    && routeSegments.some((segment) => decodeRoutePolyline(segment.encoded).length > 1);

  useEffect(() => {
    if (!walkingRouteKey || !directionsVenue || !walkingOrigin) {
      setWalkingRouteResult(null);
      setRouteUpdateError(null);
      return;
    }
    setRouteUpdateError(null);
    const cached = walkingRouteCache.current.get(walkingRouteKey);
    if (cached) {
      setWalkingRouteResult({ key: walkingRouteKey, route: cached });
      return;
    }
    const controller = new AbortController();
    if (!navigationActive) setWalkingRouteResult(null);
    const url = `${PANDA_RUNTIME_API}/api/partner/venues/${encodeURIComponent(directionsVenue.id)}/walking`
      + `?latitude=${encodeURIComponent(walkingOrigin.latitude)}&longitude=${encodeURIComponent(walkingOrigin.longitude)}`;
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Could not update walking directions. Try again in a moment.');
        const data: unknown = await response.json();
        if (!data || typeof data !== 'object' || !('distanceMeters' in data)
          || !('durationMinutes' in data) || typeof data.distanceMeters !== 'number'
          || typeof data.durationMinutes !== 'number') throw new Error('Walking directions are unavailable right now.');
        const steps = 'steps' in data ? parseWalkingSteps(data.steps) : [];
        if (navigationActive && !steps.length) throw new Error('Could not update walking directions. Your previous steps are still available.');
        return {
          distanceMeters: data.distanceMeters,
          durationMinutes: data.durationMinutes,
          polyline: 'polyline' in data && typeof data.polyline === 'string' ? data.polyline : undefined,
          steps,
        };
      })
      .then((route) => {
        if (!controller.signal.aborted && route) {
          walkingRouteCache.current.set(walkingRouteKey, route);
          setWalkingRouteResult({ key: walkingRouteKey, route });
          setRouteUpdateError(null);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setRouteUpdateError(error instanceof Error ? error.message : 'Walking directions are unavailable right now.');
        }
      });
    return () => controller.abort();
  }, [walkingRouteKey, routeRetryKey]);

  const refreshTransit = useCallback(async () => {
    const venueId = directionsVenue?.id;
    if (!venueId || !isGooglePlaceVenue(directionsVenue) || transitRefreshing) return;
    setTransitRefreshing(true);
    setTransitError(null);
    try {
      // Transit plans start from the phone's current position, not the
      // location that was captured when the discovery map first opened.
      const location = await refreshLocation(!coordinates);
      if (location.status !== 'ready') {
        throw new Error(location.status === 'permission-denied'
          ? 'Allow location access to find nearby departures.'
          : 'Your current location is unavailable. Please try again.');
      }
      const url = `${PANDA_RUNTIME_API}/api/partner/venues/${encodeURIComponent(venueId)}/transit`
        + `?latitude=${encodeURIComponent(location.coordinates.latitude)}`
        + `&longitude=${encodeURIComponent(location.coordinates.longitude)}`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(response.status === 429
        ? 'Please wait a moment before refreshing departures.'
        : 'Transit connections are unavailable right now.');
      const data = await response.json() as {
        originStation?: { name?: string; latitude?: number; longitude?: number };
        destinationStation?: { name?: string; latitude?: number; longitude?: number };
        originWalk?: { durationMinutes?: number; distanceMeters?: number; polyline?: string } | null;
        transitRoute?: {
          durationMinutes?: number; distanceMeters?: number; steps?: unknown[];
          polyline?: string; updatedAt?: string;
        } | null;
        venueWalk?: { durationMinutes?: number; distanceMeters?: number; polyline?: string } | null;
        updatedAt?: string;
      };
      const origin = data.originStation;
      const destination = data.destinationStation;
      const route = data.transitRoute;
      if (!origin?.name || !destination?.name
        || !Number.isFinite(origin.latitude) || !Number.isFinite(origin.longitude)
        || !Number.isFinite(destination.latitude) || !Number.isFinite(destination.longitude)
        || typeof route?.durationMinutes !== 'number' || !Array.isArray(route.steps)) {
        throw new Error('No usable public transport journey was found.');
      }
      const parsed = parseTransitSteps(JSON.stringify(route.steps));
      if (!parsed.some((step) => step.mode === 'TRANSIT')) {
        throw new Error('No public transport connection was found.');
      }
      const nextTransit: TransitRouteContext = {
        originName: origin.name,
        destinationName: destination.name,
        originWalkMinutes: String(data.originWalk?.durationMinutes ?? ''),
        originWalkDistance: String(data.originWalk?.distanceMeters ?? ''),
        durationMinutes: String(route.durationMinutes),
        distanceMeters: String(route.distanceMeters ?? ''),
        steps: parsed,
        walkMinutes: String(data.venueWalk?.durationMinutes ?? ''),
        walkDistance: String(data.venueWalk?.distanceMeters ?? ''),
        originPolyline: data.originWalk?.polyline ?? '',
        polyline: route.polyline ?? '',
        destinationPolyline: data.venueWalk?.polyline ?? '',
        updatedAt: route.updatedAt ?? data.updatedAt,
      };
      const routeLineNames = parsed
        .filter((step) => step.mode === 'TRANSIT')
        .map((step) => step.lineName || step.headsign || step.arrivalStop || 'Transit');
      const lineSignature = routeLineNames.join(' → ');
      const durationMinutes = Number(route.durationMinutes);
      const previousRoute = routeWatchSnapshot.current;
      const nextRouteSnapshot = { venueId, lines: lineSignature, durationMinutes };
      const routeChange = routeWatchEnabledRef.current
        ? describeTransitRouteChange(previousRoute, nextRouteSnapshot, directionsVenue?.name || 'your destination')
        : null;
      let disruptionMessage = '';
      if (routeWatchEnabledRef.current && routeLineNames.some((line) => (
        TFL_TUBE_LINES.has(line.toLowerCase().replace(/\bline\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim())
      ))) {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 5_000);
        try {
          const tflResponse = await fetch('https://api.tfl.gov.uk/Line/Mode/tube/Status?detail=true', {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
          });
          if (tflResponse.ok) {
            const tflPayload = await tflResponse.json() as unknown;
            const disruption = findTflRouteDisruption(routeLineNames, tflPayload);
            const disruptionKey = disruption ? `${disruption.lineId}:${disruption.status}:${disruption.reason}` : '';
            if (disruption && disruptionKey !== routeWatchDisruption.current) {
              disruptionMessage = `${disruption.lineName} line: ${disruption.status}${disruption.reason ? `. ${disruption.reason}` : ''}`;
              routeWatchDisruption.current = disruptionKey;
            } else if (!disruption) {
              routeWatchDisruption.current = '';
            }
          }
        } catch {
          // TfL is a London-only status overlay; Google route checks still work if it is unavailable.
        } finally {
          clearTimeout(timeout);
        }
      }
      if (routeChange || disruptionMessage) {
        const body = [routeChange?.message, disruptionMessage].filter(Boolean).join(' ');
        void Notifications.scheduleNotificationAsync({
          content: {
            title: 'Your Panda route changed',
            body,
            sound: 'default',
            data: {
              kind: 'PANDA_ROUTE_CHANGE',
              venueId,
              directionsVenueData: directionsVenue ? JSON.stringify(directionsVenue) : '',
            },
          },
          trigger: null,
        }).catch(() => undefined);
        setRouteWatchStatus(disruptionMessage || routeChange?.message || 'Your route changed. Panda has sent a notification.');
      }
      routeWatchSnapshot.current = { venueId, lines: lineSignature, durationMinutes };
      setFreshTransit({
        venueId,
        route: nextTransit,
        stations: {
          origin: { name: origin.name, coordinate: { latitude: origin.latitude!, longitude: origin.longitude! } },
          destination: {
            name: destination.name,
            coordinate: { latitude: destination.latitude!, longitude: destination.longitude! },
          },
        },
      });
    } catch (error) {
      setTransitError(error instanceof Error ? error.message : 'Transit connections are unavailable right now.');
    } finally {
      setTransitRefreshing(false);
    }
  }, [coordinates, directionsVenue?.id, directionsVenue?.source, refreshLocation, transitRefreshing]);

  useEffect(() => {
    if (!directionsVenue || routeMode !== 'transit' || !coordinates) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refreshTransit();
    }, 60_000);
    return () => clearInterval(timer);
  }, [coordinates, directionsVenue?.id, routeMode, refreshTransit]);

  useEffect(() => {
    routeWatchEnabledRef.current = routeWatchEnabled;
  }, [routeWatchEnabled]);

  useEffect(() => {
    routeWatchEnabledRef.current = false;
    routeWatchSnapshot.current = null;
    routeWatchDisruption.current = '';
    setRouteWatchEnabled(false);
    setRouteWatchStatus(null);
  }, [directionsVenue?.id]);

  const toggleRouteWatch = async () => {
    setRouteWatchStatus(null);
    if (routeWatchEnabled) {
      routeWatchEnabledRef.current = false;
      routeWatchDisruption.current = '';
      setRouteWatchEnabled(false);
      setRouteWatchStatus('Route alerts are off for this journey.');
      return;
    }
    if (Platform.OS === 'web') {
      setRouteWatchStatus('Route alerts are available in the Panda mobile app.');
      return;
    }
    try {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('panda-route-changes', {
          name: 'Route changes',
          importance: Notifications.AndroidImportance.DEFAULT,
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
        });
      }
      let permission = await Notifications.getPermissionsAsync();
      if (!permission.granted && permission.canAskAgain) {
        permission = await Notifications.requestPermissionsAsync();
      }
      const notificationsAllowed = permission.granted
        || permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
      if (!notificationsAllowed) {
        setRouteWatchStatus('Allow Panda notifications in your device settings to receive route alerts.');
        return;
      }
      const currentRoute = transitRoute;
      routeWatchDisruption.current = '';
      if (currentRoute) {
        routeWatchSnapshot.current = {
          venueId: directionsVenue?.id || '',
          lines: currentRoute.steps
            .filter((step) => step.mode === 'TRANSIT')
            .map((step) => step.lineName || step.headsign || step.arrivalStop || 'Transit')
            .join(' → '),
          durationMinutes: Number(currentRoute.durationMinutes),
        };
      }
      routeWatchEnabledRef.current = true;
      setRouteWatchEnabled(true);
      setRouteWatchStatus('Panda will check this transit route while the app is open.');
    } catch {
      setRouteWatchStatus('Panda could not enable route alerts just now. Please try again.');
    }
  };

  const stopNavigation = () => {
    setWalkStartRequested(false);
    setNavigationActive(false);
    setNavigationPosition(null);
    setNavigationOrigin(null);
    setNavigationStepIndex(0);
    setNavigationError(null);
    setRouteUpdateError(null);
    previousGpsFix.current = null;
    lastStepAdvancePosition.current = null;
  };

  useEffect(() => {
    if (!navigationActive || routeMode !== 'walking' || Platform.OS === 'web') return;
    let stopped = false;
    let subscription: Location.LocationSubscription | undefined;
    void (async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) throw new Error('Allow location access to navigate while walking.');
        subscription = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 5 },
          ({ coords }) => {
            if (stopped || !Number.isFinite(coords.latitude) || !Number.isFinite(coords.longitude)) return;
            const position = { latitude: coords.latitude, longitude: coords.longitude };
            setNavigationPosition(position);
            if (coords.accuracy != null && coords.accuracy > 40) {
              setNavigationError('Waiting for a more accurate location fix.');
              return;
            }
            setNavigationError(null);
            const steps = walkingRoute?.steps;
            const priorFix = previousGpsFix.current;
            previousGpsFix.current = position;
            if (!steps?.length || Date.now() - lastStepAdvanceAt.current < 4000) return;
            setNavigationStepIndex((current) => {
              const target = steps[current]?.endLocation;
              if (!target || current >= steps.length - 1) return current;
              const movedSinceAdvance = !lastStepAdvancePosition.current
                || distanceBetweenCoordinates(lastStepAdvancePosition.current, position)
                  >= Math.min(12, Math.max(5, steps[current].distanceMeters * 0.4));
              if (!movedSinceAdvance) return current;
              const threshold = Math.max(14, Math.min(24, coords.accuracy ?? 18));
              const closeToTurn = distanceBetweenCoordinates(position, target) <= threshold;
              const travelled = priorFix ? distanceBetweenCoordinates(priorFix, position) : 0;
              const passage = priorFix && travelled >= 8 && travelled <= 120
                ? distanceFromCoordinateToSegment(target, priorFix, position) : null;
              const crossedTurn = passage && passage.distanceMeters <= threshold && passage.progress >= 0.2;
              if (!closeToTurn && !crossedTurn) {
                return current;
              }
              lastStepAdvanceAt.current = Date.now();
              lastStepAdvancePosition.current = position;
              return Math.min(current + 1, steps.length - 1);
            });
          },
        );
        if (stopped) subscription.remove();
      } catch (error) {
        if (stopped) return;
        setNavigationActive(false);
        setNavigationError(error instanceof Error ? error.message : 'Location updates are unavailable.');
      }
    })();
    return () => {
      stopped = true;
      subscription?.remove();
    };
  }, [navigationActive, routeMode, directionsVenue?.id, walkingRoute?.steps]);

  useEffect(() => {
    if (!walkStartRequested || routeMode !== 'walking' || !directionsVenue) return;
    if (routeUpdateError) {
      setWalkStartRequested(false);
      return;
    }
    if (!walkingRoute?.steps?.length) return;
    setWalkStartRequested(false);
    if (Platform.OS === 'web') {
      setNavigationError('Start walking navigation in the Panda Android app.');
      return;
    }
    if (!coordinates) {
      setNavigationError('Allow location access to start walking navigation.');
      return;
    }
    setNavigationError(null);
    setNavigationOrigin(coordinates);
    setNavigationStepIndex(0);
    lastStepAdvanceAt.current = 0;
    lastStepAdvancePosition.current = null;
    previousGpsFix.current = null;
    setNavigationActive(true);
  }, [walkStartRequested, routeMode, directionsVenue?.id, routeUpdateError, walkingRoute?.steps, coordinates]);

  const changeRouteMode = (mode: 'walking' | 'transit') => {
    if (mode !== 'walking') stopNavigation();
    if (mode !== 'transit') {
      routeWatchEnabledRef.current = false;
      routeWatchDisruption.current = '';
      setRouteWatchEnabled(false);
      setRouteWatchStatus(null);
    }
    setRouteMode(mode);
    if (mode === 'walking' && !navigationActive) setWalkStartRequested(true);
    if (mode === 'transit' && !transitRoute) void refreshTransit();
  };
  const filteredVenues = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return plannerActive ? plannerVenues : mapVenues.slice(0, 12);
    const localMatches = baseMapVenues
      .filter((venue) =>
        [venue.name, venue.type, venue.category, venue.neighborhood, venue.fullAddress]
          .join(' ')
          .toLowerCase()
          .includes(query),
      );
    return mergeGoogleMapSearchResults(googleSearchVenues, localMatches).slice(0, 12);
  }, [baseMapVenues, googleSearchVenues, mapVenues, plannerActive, plannerVenues, searchQuery]);

  useEffect(() => {
    const query = searchQuery.trim();
    if (plannerActive || query.length < 2) {
      setGoogleSearchVenues([]);
      setGoogleSearchLoading(false);
      setGoogleSearchError(null);
      setGoogleSearchCompletedQuery(query);
      return;
    }
    const controller = new AbortController();
    setGoogleSearchVenues([]);
    setGoogleSearchError(null);
    setGoogleSearchCompletedQuery('');
    setGoogleSearchLoading(true);
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const response = await fetch(`${PANDA_RUNTIME_API}/api/panda-ai`, {
            method: 'POST',
            signal: controller.signal,
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              venuesOnly: true,
              query,
              ...(coordinates ? {
                location: { lat: coordinates.latitude, lng: coordinates.longitude },
              } : {}),
            }),
          });
          if (!response.ok) {
            throw new Error(response.status === 429
              ? 'Google place search is busy. Try again in a moment.'
              : 'Google place search is unavailable right now.');
          }
          const payload = await response.json() as { venues?: unknown };
          const rawResults = Array.isArray(payload.venues) ? payload.venues : [];
          const normalized = rawResults
            .map((item) => normalizeGoogleMapSearchVenue(
              item,
              coordinates ? { latitude: coordinates.latitude, longitude: coordinates.longitude } : null,
            ))
            .filter((venue): venue is Venue => venue !== null);
          if (!controller.signal.aborted) setGoogleSearchVenues(normalized.slice(0, 12));
        } catch (error) {
          if (!controller.signal.aborted) {
            setGoogleSearchError(error instanceof Error ? error.message : 'Google place search is unavailable right now.');
          }
        } finally {
          if (!controller.signal.aborted) {
            setGoogleSearchLoading(false);
            setGoogleSearchCompletedQuery(query);
          }
        }
      })();
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [coordinates, plannerActive, searchQuery]);

  const closeDirections = () => {
    stopNavigation();
    routeWatchEnabledRef.current = false;
    routeWatchDisruption.current = '';
    setRouteWatchEnabled(false);
    setFreshTransit(null);
    if (directionsReturn === 'back') {
      if (plannerContextAvailable) {
        backToPlanner();
        return;
      }
      const returnVenue = directionsVenue ?? dynamicDirectionsVenue;
      if (returnVenue) {
        router.dismissTo({
          pathname: '/venue/[id]',
          params: {
            id: returnVenue.id,
            venueData: JSON.stringify(returnVenue),
          },
        });
        return;
      }
      if (router.canGoBack()) {
        router.back();
        return;
      }
    }
    setDirectionsVenue(null);
    clearRouteParams();
    setResultsRailVisible(true);
  };
  const returnFromMap = () => {
    stopNavigation();
    routeWatchEnabledRef.current = false;
    routeWatchDisruption.current = '';
    setRouteWatchEnabled(false);
    if (returnTo === 'panda-me') {
      if (router.canDismiss()) {
        router.dismissTo('/(tabs)/panda-me');
      } else {
        router.replace('/(tabs)/panda-me');
      }
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const clearRouteParams = () => {
    if (!directionsVenueId && !transitOriginName) return;
    router.setParams({
      directionsVenueId: '',
      directionsVenueData: '',
      directionsReturn: 'map',
      transitOriginName: '',
      transitDestinationName: '',
      transitOriginCoordinates: '',
      transitDestinationCoordinates: '',
      transitOriginPolyline: '',
      transitPolyline: '',
      transitDestinationPolyline: '',
      transitOriginWalkMinutes: '',
      transitOriginWalkDistance: '',
      transitDurationMinutes: '',
      transitDistanceMeters: '',
      transitSteps: '',
      transitWalkMinutes: '',
      transitWalkDistance: '',
      transitUpdatedAt: '',
    });
  };
  const backToPlanner = () => {
    const plannerHref = {
      pathname: '/' as const,
      params: {
        openPlanner: String(plannerMode || 'night'),
        plannerRequest: String(Date.now()),
        plannerIds: String(plannerIds || ''),
        plannerVenues: String(plannerVenueData || ''),
        plannerLocation: String(plannerLocation || 'Current location'),
        plannerPrice: String(plannerPrice || '££'),
      },
    };
    if (router.canDismiss()) {
      router.dismissTo(plannerHref);
      return;
    }
    router.replace(plannerHref);
  };

  const selectVenue = (venue: Venue, clearSearch = false) => {
    stopNavigation();
    setFreshTransit(null);
    const baseIndex = baseMapVenues.findIndex((item) => item.id === venue.id);
    const isLocalVenue = baseIndex >= 0;
    const currentIndex = mapVenues.findIndex((item) => item.id === venue.id);
    if (!isLocalVenue && currentIndex < 0) return;
    if (isLocalVenue) {
      setSelectedGoogleVenue(null);
      setSelectedIndex(baseIndex);
    } else {
      setSelectedGoogleVenue(venue);
      setSelectedIndex(clearSearch ? 0 : currentIndex);
    }
    setDirectionsVenue(null);
    clearRouteParams();
    setSearchFocused(false);
    setResultsRailVisible(clearSearch);
    if (clearSearch) {
      setSearchSubmitPending(false);
      setSearchQuery('');
    }
    Keyboard.dismiss();
    const railSource = clearSearch
      ? isLocalVenue ? baseMapVenues.slice(0, 12) : [venue, ...baseMapVenues].slice(0, 12)
      : filteredVenues;
    const railIndex = railSource.findIndex((item) => item.id === venue.id);
    if (railIndex >= 0) {
      const scrollToVenue = () =>
        railRef.current?.scrollTo({ x: railIndex * (CARD_WIDTH + RAIL_GAP), animated: true });
      if (clearSearch && typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(scrollToVenue);
      } else {
        scrollToVenue();
      }
    }
  };

  const handleSearchSubmit = () => {
    Keyboard.dismiss();
    if (filteredVenues[0]) {
      selectVenue(filteredVenues[0], true);
      return;
    }
    if (searchQuery.trim().length >= 2) {
      setSearchSubmitPending(true);
      setSearchFocused(true);
    }
  };

  useEffect(() => {
    const query = searchQuery.trim();
    if (!searchSubmitPending || googleSearchLoading || googleSearchCompletedQuery !== query) return;
    const firstResult = filteredVenues[0];
    setSearchSubmitPending(false);
    if (firstResult) {
      selectVenue(firstResult, true);
    } else {
      setGoogleSearchError(current => current || 'No Google places matched that search. Try adding a city or area.');
    }
  }, [filteredVenues, googleSearchCompletedQuery, googleSearchLoading, searchQuery, searchSubmitPending, selectVenue]);

  const openDirections = (venue: Venue) => {
    recordVenueActivity('directions_click', venue);
    stopNavigation();
    setFreshTransit(null);
    clearRouteParams();
    setSelectedIndex(Math.max(0, mapVenues.findIndex((item) => item.id === venue.id)));
    setDirectionsVenue(venue);
    setRouteMode('walking');
    setResultsRailVisible(false);
    setSearchFocused(false);
    Keyboard.dismiss();
  };

  useEffect(() => {
    if (directionsVenueId) {
      setRouteMode(transitOriginName && transitDestinationName ? 'transit' : 'walking');
    }
  }, [directionsVenueId, transitOriginName, transitDestinationName]);

  useEffect(() => {
    const requestedVenueId = String(directionsVenueId || '');
    if (!requestedVenueId) return;
    const requestedIndex = mapVenues.findIndex((venue) => venue.id === requestedVenueId);
    if (requestedIndex < 0) return;
    setSelectedIndex(requestedIndex);
    setDirectionsVenue(mapVenues[requestedIndex]);
    setResultsRailVisible(false);
    setSearchFocused(false);
    const timer = setTimeout(
      () => railRef.current?.scrollTo({ x: requestedIndex * (CARD_WIDTH + RAIL_GAP), animated: true }),
      80,
    );
    return () => clearTimeout(timer);
  }, [directionsVenueId, mapVenues]);

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.screen, { backgroundColor: colors.secondary }]}>
      <GoogleMapSurface
        authBackgroundColor={colors.background}
        venues={mapVenues}
        selectedVenue={selectedVenue}
        onSelectVenue={(venue) => selectVenue(venue, true)}
        routeVenues={plannerActive ? plannerVenues : directionsVenue ? [directionsVenue] : []}
        userCoordinates={navigationActive ? navigationPosition ?? coordinates : coordinates}
        followUser={navigationActive && navigationPosition !== null}
        routeSegments={routeSegments}
        stations={directionsVenue && routeMode === 'transit' ? stationCoordinates : null}
      />

      {Platform.OS === 'web' && !directionsVenue && !plannerActive ? (
      <View pointerEvents="box-none" style={styles.markerLayer}>
        {markerLayout.slice(0, mapVenues.length).map((marker, index) => {
          const markerVenue = mapVenues[index % mapVenues.length];
          return (
          <Pressable
            key={`${marker.left}-${marker.top}`}
            accessibilityLabel={`Select ${markerVenue.name} on map`}
            accessibilityRole="button"
            onPress={() => selectVenue(markerVenue)}
            style={[
              styles.mapMarker,
              { left: marker.left, top: marker.top },
              selectedIndex === index && styles.selectedMarker,
            ]}
          >
            <View
              style={[
                styles.pin,
                { backgroundColor: selectedIndex === index ? colors.green600 : colors.green800 },
              ]}
            >
              <Text style={[styles.pinText, { color: colors.primaryForeground }]}>
                {marker.price}
              </Text>
            </View>
          </Pressable>
          );
        })}
      </View>
      ) : null}

      {!directionsVenue && !plannerActive ? (
      <View style={[styles.searchShell, { top: Math.max(14, insets.top + 8) }]}>
        <View style={[styles.searchField, { backgroundColor: colors.card }]}>
          <Pressable
            accessibilityLabel={returnTo === 'panda-me' ? 'Back to Panda Me' : 'Close map'}
            accessibilityRole="button"
            hitSlop={8}
            onPress={returnFromMap}
            style={styles.mapBackButton}
          >
            <Feather name="arrow-left" size={18} color={colors.green800} />
          </Pressable>
          <Ionicons name="search" size={20} color={colors.green700} />
          <TextInput
            testID="map-search"
            accessibilityLabel="Search places on map"
            autoCapitalize="none"
            onChangeText={(value) => {
              setSearchSubmitPending(false);
              setSearchQuery(value);
            }}
            onFocus={() => setSearchFocused(true)}
            onSubmitEditing={handleSearchSubmit}
            placeholder="Search places, food or areas"
            placeholderTextColor={colors.mutedForeground}
            returnKeyType="search"
            style={[styles.searchInput, { color: colors.foreground }]}
            value={searchQuery}
          />
          {searchQuery ? (
            <Pressable
              accessibilityLabel="Clear map search"
              accessibilityRole="button"
              onPress={() => setSearchQuery('')}
              style={styles.clearSearch}
            >
              <Feather name="x-circle" size={18} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
        {searchFocused && searchQuery.trim() ? (
          <View style={[styles.searchResults, { backgroundColor: colors.card }]}>
            {filteredVenues.length ? (
              filteredVenues.slice(0, 5).map((venue) => (
                <Pressable
                  key={venue.id}
                  accessibilityLabel={`Select search result ${venue.name}`}
                  accessibilityRole="button"
                  onPress={() => selectVenue(venue, true)}
                  style={({ pressed }) => [styles.searchResult, pressed && styles.pressed]}
                >
                  <View style={[styles.searchResultIcon, { backgroundColor: colors.secondary }]}>
                    <Ionicons name="location-outline" size={17} color={colors.green700} />
                  </View>
                  <View style={styles.searchResultCopy}>
                    <Text numberOfLines={1} style={[styles.searchResultName, { color: colors.foreground }]}>
                      {venue.name}
                    </Text>
                    <Text numberOfLines={1} style={[styles.searchResultMeta, { color: colors.mutedForeground }]}>
                      {venue.type} · {venue.neighborhood}
                    </Text>
                  </View>
                  <Feather name="arrow-up-right" size={16} color={colors.border} />
                </Pressable>
              ))
            ) : googleSearchLoading ? (
              <Text style={[styles.noResults, { color: colors.mutedForeground }]}>Searching Google Maps…</Text>
            ) : (
              <Text style={[styles.noResults, { color: colors.mutedForeground }]}>
                {googleSearchError || 'No matching places yet. Try a venue name with its city.'}
              </Text>
            )}
            {googleSearchLoading && filteredVenues.length ? (
              <Text style={[styles.noResults, { color: colors.mutedForeground }]}>Searching Google Maps…</Text>
            ) : null}
          </View>
        ) : null}
      </View>
      ) : null}

      {plannerActive ? (
        <View
          style={[
            styles.plannerBanner,
            {
              backgroundColor: colors.green800,
              top: Math.max(16, insets.top + 10),
            },
          ]}
        >
          <View style={styles.plannerBannerCopy}>
            <Text style={[styles.plannerBannerEyebrow, { color: colors.honey }]}>PANDA ROUTE</Text>
            <Text style={[styles.plannerBannerTitle, { color: colors.primaryForeground }]}>
              {plannerMode === 'morning' ? 'Your morning' : plannerMode === 'lunch' ? 'Your lunch' : 'Your night'} · {plannerVenues.length} stops
            </Text>
            <Text style={{ color: colors.mint300, fontSize: 11, marginTop: 4 }}>
              {plannerOverLimitWalks
                ? `${plannerOverLimitWalks} walk${plannerOverLimitWalks === 1 ? '' : 's'} exceed the ${PLANNER_MAX_WALK_MINUTES}-minute limit · choose transit`
                : plannerWalkingLegs.length
                ? `${Math.ceil(plannerWalkingLegs.reduce((total, leg) => total + leg.durationMinutes, 0))} min walking between stops`
                : plannerWalking.key === plannerWalkingKey && plannerWalking.state === 'error'
                  ? 'Walking paths unavailable · numbered stop order shown'
                  : 'Checking walking paths between stops…'}
            </Text>
            <View style={styles.plannerStopRow}>
              {plannerVenues.slice(0, 3).map((venue, index) => (
                <View key={venue.id} style={styles.plannerStop}>
                  <View style={[styles.plannerStopNumber, { backgroundColor: colors.honey }]}>
                    <Text style={[styles.plannerStopNumberText, { color: colors.honeyInk }]}>{index + 1}</Text>
                  </View>
                  <Text numberOfLines={1} style={[styles.plannerStopName, { color: colors.primaryForeground }]}>
                    {venue.name}
                  </Text>
                </View>
              ))}
            </View>
            {plannerOverLimitWalks ? (
              <View style={styles.plannerLegActionRow}>
                {plannerWalkingLegs.map((leg, index) => {
                  if (!leg.overLimit) return null;
                  const origin = plannerVenues[index];
                  const destination = plannerVenues[index + 1];
                  if (!origin || !destination) return null;
                  const transitLink = buildPlannerTransitLink(origin, destination);
                  if (!transitLink) return null;
                  return (
                    <Pressable
                      key={`${origin.id}-${destination.id}`}
                      accessibilityLabel={`Transit directions from ${origin.name} to ${destination.name}`}
                      accessibilityRole="button"
                      onPress={() => {
                        void Linking.openURL(transitLink).catch(() => {
                          Alert.alert('Transit directions unavailable', 'Could not open transit directions for this Planner leg.');
                        });
                      }}
                      style={[styles.plannerLegAction, { backgroundColor: colors.honey }]}
                    >
                      <Ionicons name="train-outline" size={13} color={colors.honeyInk} />
                      <Text numberOfLines={1} style={[styles.plannerLegActionText, { color: colors.honeyInk }]}>
                        Transit to {destination.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>
          <Pressable
            accessibilityLabel="Back to Planner"
            accessibilityRole="button"
            onPress={backToPlanner}
            style={[styles.backToPlanner, { backgroundColor: colors.honey }]}
          >
            <Feather name="arrow-left" size={15} color={colors.honeyInk} />
            <Text style={[styles.backToPlannerText, { color: colors.honeyInk }]}>Back to Planner</Text>
          </Pressable>
        </View>
      ) : null}

      {!directionsVenue && !plannerActive ? (
      <Pressable
        accessibilityLabel={returnTo === 'panda-me' ? 'Back to Panda Me' : 'Close map'}
        accessibilityRole="button"
        onPress={returnFromMap}
        style={[styles.closeButton, { backgroundColor: colors.card, top: Math.max(14, insets.top + 8) }]}
      >
        <Feather name="x" size={21} color={colors.foreground} />
      </Pressable>
      ) : null}

      {directionsVenue ? (
        <PandaRouteSheet
          insetsBottom={insets.bottom}
          onClose={closeDirections}
          closeLabel={directionsReturn === 'back' ? 'Back to venue' : 'Close directions'}
          transitRoute={transitRoute}
          walkingRoute={walkingRoute}
          walkingLimitMinutes={plannerContextAvailable ? PLANNER_MAX_WALK_MINUTES : undefined}
          walkingLimitExceeded={plannerWalkingRouteOverLimit}
          mode={routeMode}
          onModeChange={changeRouteMode}
          hasMappedRoute={hasMappedRoute}
          transitAvailable={isGooglePlaceVenue(directionsVenue)}
          transitRefreshing={transitRefreshing}
          transitError={transitError}
          routeWatchEnabled={routeWatchEnabled}
          routeWatchStatus={routeWatchStatus}
          onRouteWatchToggle={() => void toggleRouteWatch()}
          onRefreshTransit={() => void refreshTransit()}
          navigationActive={navigationActive}
          navigationStepIndex={navigationStepIndex}
          navigationError={routeUpdateError ?? navigationError}
          onStartNavigation={() => {
            if (
              plannerContextAvailable
              && walkingRoute
              && walkingRoute.durationMinutes > PLANNER_MAX_WALK_MINUTES
            ) {
              setNavigationError(`Planner walks are limited to ${PLANNER_MAX_WALK_MINUTES} minutes. Choose transit or Uber.`);
              return;
            }
            if (!walkingRoute?.steps?.length) {
              setNavigationError('Step-by-step walking directions are unavailable for this route.');
              return;
            }
            setWalkStartRequested(true);
          }}
          onStopNavigation={stopNavigation}
          onReroute={() => {
            if (!navigationPosition) {
              setNavigationError('Waiting for your current location before updating the route.');
              return;
            }
            setNavigationStepIndex(0);
            setNavigationOrigin(navigationPosition);
            setNavigationError(null);
            setRouteUpdateError(null);
            lastStepAdvancePosition.current = null;
            previousGpsFix.current = null;
            setRouteRetryKey((value) => value + 1);
          }}
          onNavigationStepChange={setNavigationStepIndex}
          venue={directionsVenue}
        />
      ) : null}

      {!directionsVenue && (plannerActive || resultsRailVisible) && filteredVenues.length > 0 && selectedVenue ? (
      <View style={[styles.railShell, { bottom: 89 + insets.bottom }]}>
        <ScrollView
          ref={railRef}
          horizontal
          contentContainerStyle={styles.railContent}
          decelerationRate="fast"
          directionalLockEnabled
          disableIntervalMomentum
          nestedScrollEnabled
          onScroll={({ nativeEvent }) => {
            const railIndex = Math.round(nativeEvent.contentOffset.x / (CARD_WIDTH + RAIL_GAP));
            const visibleVenue = filteredVenues[railIndex];
            if (!visibleVenue) return;
            const venueIndex = mapVenues.findIndex((item) => item.id === visibleVenue.id);
            if (venueIndex >= 0 && venueIndex !== selectedIndex) setSelectedIndex(venueIndex);
          }}
          scrollEventThrottle={16}
          showsHorizontalScrollIndicator={false}
          snapToInterval={CARD_WIDTH + RAIL_GAP}
          snapToAlignment="start"
          onMomentumScrollEnd={({ nativeEvent }) => {
            const railIndex = Math.round(nativeEvent.contentOffset.x / (CARD_WIDTH + RAIL_GAP));
            if (filteredVenues[railIndex]) selectVenue(filteredVenues[railIndex]);
          }}
        >
          {filteredVenues.map((venue) => {
            const venueIndex = mapVenues.findIndex((item) => item.id === venue.id);
            const selected = venueIndex === selectedIndex;
            return (
              <View
                key={venue.id}
                style={[
                  styles.venueCard,
                  { backgroundColor: colors.card, borderColor: selected ? colors.green600 : colors.border },
                ]}
              >
                <View style={styles.venueImageFrame}>
                  <VenuePhoto venue={venue} venueId={venue.id} venueName={venue.name} height={110} />
                </View>
                <View style={styles.venueCardCopy}>
                  <Text numberOfLines={1} style={[styles.venueCardName, { color: colors.foreground }]}>
                    {venue.name}
                  </Text>
                  <Text numberOfLines={1} style={[styles.venueCardMeta, { color: colors.mutedForeground }]}>
                    {venue.distance} · {venue.walkingTime} · {venue.price || '££'}
                  </Text>
                  <View style={styles.venueCardActions}>
                    <ReserveButton venue={venue} activitySurface="map" compact />
                    <Pressable
                      accessibilityLabel={`Get directions to ${venue.name}`}
                      accessibilityRole="button"
                      onPress={() => openDirections(venue)}
                      style={[styles.cardDirectionsButton, { backgroundColor: colors.honey }]}
                    >
                      <Ionicons name="navigate-outline" size={14} color={colors.honeyInk} />
                      <Text style={[styles.cardDirectionsText, { color: colors.honeyInk }]}>Directions</Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel={`Open ${venue.name}`}
                      accessibilityRole="button"
                      onPress={() =>
                        router.push({
                          pathname: '/venue/[id]',
                          params: {
                            id: venue.id,
                            venueData: JSON.stringify(venue),
                            ...(plannerContextAvailable
                              ? {
                                  fromPlanner: '1',
                                  plannerIds: String(plannerIds || ''),
                                  plannerVenues: String(plannerVenueData || ''),
                                  plannerMode: String(plannerMode || 'night'),
                                  plannerLocation: String(plannerLocation || 'Current location'),
                                  plannerPrice: String(plannerPrice || '££'),
                                }
                              : liveVenues.some((item) => item.id === venue.id)
                                ? {
                                    plannerVenues: JSON.stringify([venue]),
                                    plannerLocation: liveArea,
                                  }
                                : {}),
                          },
                        })
                      }
                      style={[styles.cardOpenButton, { backgroundColor: colors.green800 }]}
                    >
                      <Feather name="chevron-right" size={18} color={colors.primaryForeground} />
                    </Pressable>
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>
        <Pressable
          accessibilityLabel="Previous venue"
          accessibilityRole="button"
          onPress={() => moveRail(-1, filteredVenues, selectedVenue, railRef, selectVenue)}
          style={[styles.railArrow, styles.railArrowLeft, { backgroundColor: colors.card }]}
        >
          <Feather name="chevron-left" size={20} color={colors.green800} />
        </Pressable>
        <Pressable
          accessibilityLabel="Next venue"
          accessibilityRole="button"
          onPress={() => moveRail(1, filteredVenues, selectedVenue, railRef, selectVenue)}
          style={[styles.railArrow, styles.railArrowRight, { backgroundColor: colors.card }]}
        >
          <Feather name="chevron-right" size={20} color={colors.green800} />
        </Pressable>
      </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

function moveRail(
  direction: -1 | 1,
  railVenues: Venue[],
  selectedVenue: Venue,
  railRef: React.RefObject<ScrollView | null>,
  selectVenue: (venue: Venue) => void,
) {
  const currentIndex = Math.max(0, railVenues.findIndex((venue) => venue.id === selectedVenue.id));
  const nextIndex = Math.min(railVenues.length - 1, Math.max(0, currentIndex + direction));
  const nextVenue = railVenues[nextIndex];
  if (!nextVenue) return;
  railRef.current?.scrollTo({ x: nextIndex * (CARD_WIDTH + RAIL_GAP), animated: true });
  selectVenue(nextVenue);
}

const GoogleMapSurface = memo(function GoogleMapSurface({
  authBackgroundColor,
  venues,
  selectedVenue,
  onSelectVenue,
  routeVenues,
  userCoordinates,
  followUser,
  routeSegments,
  stations,
}: {
  authBackgroundColor: string;
  venues: Venue[];
  selectedVenue?: Venue;
  onSelectVenue: (venue: Venue) => void;
  routeVenues: Venue[];
  userCoordinates: { latitude: number; longitude: number } | null;
  followUser: boolean;
  routeSegments: { encoded: string; mode: 'walking' | 'transit' }[];
  stations: { origin: { name: string; coordinate: { latitude: number; longitude: number } }; destination: { name: string; coordinate: { latitude: number; longitude: number } } } | null;
}) {
  // A fixed embeddable map URL avoids Google's non-embeddable directions
  // pages and preserves the iframe while Panda's own overlays change.
  const mapQuery = `https://maps.google.com/maps?q=${GOOGLE_MAP_CENTER}&z=14&output=embed`;

  if (Platform.OS !== 'web') {
    return (
      <NativeGoogleMap
        backgroundColor={authBackgroundColor}
        venues={venues}
        selectedVenue={selectedVenue}
        onSelectVenue={onSelectVenue}
        routeVenues={routeVenues}
        userCoordinates={userCoordinates}
        followUser={followUser}
        routeSegments={routeSegments}
        stations={stations}
      />
    );
  }

  return createElement('div', {
    style: {
      bottom: 0,
      isolation: 'isolate',
      left: 0,
      overflow: 'hidden',
      pointerEvents: 'auto',
      position: 'absolute',
      right: 0,
      top: 0,
      zIndex: 0,
    },
  }, createElement('iframe', {
      key: 'panda-google-map',
      title: 'Panda venues on Google Maps',
      src: mapQuery,
      loading: 'eager',
      referrerPolicy: 'no-referrer-when-downgrade',
      style: {
        border: 0,
        display: 'block',
        height: '100%',
        width: '100%',
      },
    }));
});

const styles = StyleSheet.create({
  screen: { flex: 1 },
  markerLayer: { ...StyleSheet.absoluteFillObject },
  searchShell: { left: 16, position: 'absolute', right: 68, zIndex: 20 },
  searchField: {
    alignItems: 'center',
    borderRadius: 17,
    elevation: 7,
    flexDirection: 'row',
    height: 48,
    paddingHorizontal: 14,
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.2,
    shadowRadius: 9,
  },
  mapBackButton: { alignItems: 'center', height: 34, justifyContent: 'center', width: 28 },
  searchInput: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 14, marginLeft: 9, paddingVertical: 0 },
  clearSearch: { padding: 3 },
  searchResults: {
    borderRadius: 17,
    elevation: 8,
    marginTop: 7,
    overflow: 'hidden',
    paddingHorizontal: 7,
    paddingVertical: 6,
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.2,
    shadowRadius: 9,
  },
  searchResult: { alignItems: 'center', borderRadius: 12, flexDirection: 'row', minHeight: 52, paddingHorizontal: 7 },
  searchResultIcon: { alignItems: 'center', borderRadius: 10, height: 32, justifyContent: 'center', width: 32 },
  searchResultCopy: { flex: 1, marginLeft: 9 },
  searchResultName: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  searchResultMeta: { fontFamily: 'Inter_500Medium', fontSize: 11, marginTop: 2 },
  noResults: { fontFamily: 'Inter_500Medium', fontSize: 13, padding: 14 },
  plannerBanner: {
    alignItems: 'center',
    borderRadius: 18,
    elevation: 7,
    flexDirection: 'row',
    left: 16,
    paddingHorizontal: 13,
    paddingVertical: 10,
    position: 'absolute',
    right: 16,
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.2,
    shadowRadius: 9,
    zIndex: 18,
  },
  plannerBannerCopy: { flex: 1 },
  plannerBannerEyebrow: { fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 1.2 },
  plannerBannerTitle: { fontFamily: 'Inter_700Bold', fontSize: 14, marginTop: 2 },
  plannerStopRow: { flexDirection: 'row', gap: 7, marginTop: 8 },
  plannerStop: { alignItems: 'center', flex: 1, flexDirection: 'row', gap: 5, minWidth: 0 },
  plannerStopNumber: { alignItems: 'center', borderRadius: 999, height: 20, justifyContent: 'center', width: 20 },
  plannerStopNumberText: { fontFamily: 'Inter_700Bold', fontSize: 9 },
  plannerStopName: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 9 },
  plannerLegActionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 7 },
  plannerLegAction: { alignItems: 'center', borderRadius: 9, flexDirection: 'row', gap: 5, maxWidth: '100%', paddingHorizontal: 8, paddingVertical: 6 },
  plannerLegActionText: { fontFamily: 'Inter_700Bold', fontSize: 9, maxWidth: 155 },
  backToPlanner: { alignItems: 'center', borderRadius: 11, flexDirection: 'row', gap: 5, paddingHorizontal: 10, paddingVertical: 9 },
  backToPlannerText: { fontFamily: 'Inter_700Bold', fontSize: 10 },
  mapMarker: { position: 'absolute', transform: [{ translateX: -19 }, { translateY: -32 }] },
  selectedMarker: { zIndex: 8 },
  pin: {
    alignItems: 'center',
    borderColor: '#FFFFFF',
    borderRadius: 20,
    borderBottomLeftRadius: 5,
    borderWidth: 2,
    elevation: 5,
    height: 38,
    justifyContent: 'center',
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.26,
    shadowRadius: 6,
    transform: [{ rotate: '45deg' }],
    width: 38,
  },
  pinText: { fontFamily: 'Inter_700Bold', fontSize: 10, transform: [{ rotate: '-45deg' }] },
  closeButton: {
    alignItems: 'center',
    borderRadius: 999,
    elevation: 5,
    height: 43,
    justifyContent: 'center',
    position: 'absolute',
    right: 14,
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 7,
    width: 43,
    zIndex: 21,
  },
  railShell: { position: 'absolute', left: 0, right: 0, zIndex: 15 },
  railContent: { gap: RAIL_GAP, paddingHorizontal: 16 },
  venueCard: {
    borderRadius: 21,
    borderWidth: 2,
    elevation: 9,
    flexDirection: 'row',
    height: 126,
    overflow: 'hidden',
    padding: 7,
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 14,
    width: CARD_WIDTH,
  },
  venueImageFrame: { backgroundColor: 'transparent', borderRadius: 15, height: 110, overflow: 'hidden', width: 92 },
  venueCardCopy: { flex: 1, justifyContent: 'space-between', marginLeft: 11, minWidth: 0, paddingVertical: 4 },
  venueCardName: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  venueCardMeta: { fontFamily: 'Inter_500Medium', fontSize: 11, marginTop: 4 },
  venueCardActions: { alignItems: 'center', flexDirection: 'row', gap: 7 },
  cardDirectionsButton: { alignItems: 'center', borderRadius: 10, flexDirection: 'row', gap: 4, paddingHorizontal: 8, paddingVertical: 8 },
  cardDirectionsText: { fontFamily: 'Inter_700Bold', fontSize: 10 },
  cardOpenButton: { alignItems: 'center', borderRadius: 10, height: 34, justifyContent: 'center', width: 34 },
  railArrow: {
    alignItems: 'center',
    borderRadius: 999,
    elevation: 6,
    height: 36,
    justifyContent: 'center',
    position: 'absolute',
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 7,
    top: 45,
    width: 36,
  },
  railArrowLeft: { left: 2 },
  railArrowRight: { right: 2 },
  pressed: { opacity: 0.7 },
});