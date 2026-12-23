import { Feather, Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { fetch as expoFetch } from 'expo/fetch';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { discoveryDayPart, orderDiscoveryCategories } from '@/utils/discovery-category-order';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DiscoveryRequestLane, discoveryDeadline } from '@/utils/discovery-request';
import {
  LatestDiscoverySelection,
  shouldFillDiscovery,
  shouldLoadMoreDiscoveryPage,
} from '@/utils/discovery-continuity';
import {
  hasUsableSearchPageIdentity,
  mergeLimitedSearchResults,
  selectLivePageVenues,
  tagSearchResultForCategory,
} from '@/utils/discovery-feed';
import {
  AppState,
  ActivityIndicator,
  FlatList,
  Linking,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BangingDrawer } from '@/components/BangingDrawer';
import { useVenueImpressions } from '@/hooks/useVenueImpressions';
import { useVenueResultAppearances } from '@/hooks/useVenueResultAppearances';
import { FilterDropdown } from '@/components/FilterDropdown';
import { PandaPlannerSheet, venueFromSearchResult } from '@/components/PandaPlannerSheet';
import { PandaWordmark } from '@/components/PandaWordmark';
import { SuggestionRow } from '@/components/SuggestionRow';
import { StaySuggestionRow } from '@/components/StaySuggestionRow';
import { StaySearchPanel, type StaySearchInput } from '@/components/StaySearchPanel';
import { airbnbSearchUrl, expediaSearchUrl, stayBookingDestination } from '@/utils/stay-booking';
import {
  collectStayPropertyPages,
  fetchLiveStayOffers,
  mapStayOffersToVenues,
  mergeStaySearchResults,
  stayCurrencyForCountry,
  stayPropertySearchQueries,
} from '@/utils/stay-search';
import { rememberStayPhotoVenue } from '@/utils/stay-photo-session';
import { getPandaTimeEmoji, getPandaTimeLabel, getPandaTimeMode } from '@/constants/panda-time';
import { PANDA_DISCOVERY_API, PANDA_RUNTIME_API } from '@/constants/services';
import { useLiveVenues } from '@/context/live-venues';
import { useSavedVenues } from '@/context/saved-venues';
import { venues, type Venue } from '@/data/venues';
import {
  classifyGooglePlace,
  isIsolatedDiscoveryVenue,
  matchesDiscoveryCategoryIsolation,
  type DiscoveryCategory,
} from '@/data/venue-categories';
import { useColors } from '@/hooks/useColors';
import {
  finiteNumberOrUndefined as finiteNumber,
  normalizeDiscoveryVenueList,
  normalizeMapCoordinate,
} from '@/utils/discovery-data-safety';
import {
  estimatedWalkingMinutes,
} from '@/utils/discovery-walking-distance';
import {
  advanceLiveSearchCursor,
  hasMoreLiveSearch,
  liveDiscoveryRingLocations,
  liveDiscoverySearchQuery,
  liveDiscoverySupplementalQueries,
  liveSearchRequest,
  LIVE_DISCOVERY_CATEGORY_LIMIT,
  LIVE_DISCOVERY_EXPANSION_RINGS_KM,
  LIVE_DISCOVERY_INITIAL_BATCH_TARGET,
  LIVE_DISCOVERY_MAX_CATEGORY_RESULTS,
  LIVE_DISCOVERY_SEARCH_QUERIES,
  nextLiveDiscoveryBatchTarget,
  shouldContinueLiveDiscoveryBatch,
  type LiveSearchCursor,
} from '@/utils/live-discovery-search';
import { recordVenueActivity, withVenueActivityContext } from '@/utils/record-venue-activity';
import { loadPartnerVenues } from '@/utils/partner-venues';
import { interleavePromotions, distanceBetween } from '@/utils/venue-actions';
import { bangingClock, isOrganicBangingVenue, rotateBanging } from '@/utils/banging-rotation';
import { getBangingAreaResults } from '@/utils/banging-area-search';
import { withoutCachedGooglePhotoReferences } from '@/utils/venue-photo-data';
import { normalizeGooglePriceRange } from '@/utils/google-price-display';
import {
  buildBangingFallbackCandidates,
  mergeBangingOrganicResults,
} from '@/utils/banging-fallback';

type TopCategory = 'All' | DiscoveryCategory;
const DISCOVERY_CATEGORY_COUNT = Object.keys(LIVE_DISCOVERY_SEARCH_QUERIES).length - 1;

const categories: Array<{
  label: TopCategory;
  emoji: string;
  icon?: 'bed-outline';
  terms: string[];
}> = [
  { label: 'All', emoji: '✨', terms: [] },
  { label: 'Indian', emoji: '🍛', terms: ['indian'] },
  { label: 'Italian', emoji: '🍝', terms: ['italian'] },
  { label: 'Chinese', emoji: '🥡', terms: ['chinese'] },
  { label: 'Spanish', emoji: '🥘', terms: ['spanish', 'iberian', 'tapas'] },
  { label: 'French', emoji: '🥐', terms: ['french'] },
  { label: 'British', emoji: '🫖', terms: ['british', 'english'] },
  { label: 'Japanese', emoji: '🍣', terms: ['japanese', 'sushi'] },
  { label: 'Mexican', emoji: '🌮', terms: ['mexican'] },
  { label: 'Pubs', emoji: '🍺', terms: ['pub', 'gastropub', 'inn', 'tavern', 'pub with rooms', 'pub accommodation'] },
  { label: 'Stays', emoji: '', icon: 'bed-outline', terms: ['hotel', 'hotels', 'bed and breakfast', 'b&b', 'guest house', 'hostel', 'airbnb', 'accommodation'] },
  { label: 'Meat', emoji: '🥩', terms: ['meat', 'steak', 'steakhouse', 'grill', 'bbq', 'barbecue', 'roast', 'churrasco'] },
  { label: 'Bar', emoji: '🍹', terms: ['bar', 'cocktail', 'pub', 'wine', 'drinks', 'nightlife'] },
  { label: 'Thai', emoji: '🍜', terms: ['thai'] },
  { label: 'Chicken', emoji: '🍗', terms: ['chicken'] },
  { label: 'Pizza', emoji: '🍕', terms: ['pizza'] },
  { label: 'Burgers', emoji: '🍔', terms: ['burger'] },
  { label: 'Coffee', emoji: '☕', terms: ['coffee', 'cafe', 'café'] },
  { label: 'Breakfast', emoji: '🍳', terms: ['breakfast'] },
  { label: 'Lunch', emoji: '🥗', terms: ['lunch'] },
  { label: 'Bottomless', emoji: '🍾', terms: ['bottomless'] },
  { label: 'Happy Hour & Deals', emoji: '🥂', terms: ['happy hour', 'deals', '2 for 1', 'two for one', 'offers', 'cocktail deals', 'drinks deals', 'bottomless', 'set menu'] },
  { label: 'Dinner', emoji: '🍽️', terms: ['dinner', 'restaurant'] },
  { label: 'Drinks', emoji: '🍸', terms: ['drink', 'bar', 'cocktail', 'wine'] },
  { label: 'Sports', emoji: '⚽', terms: ['sport', 'football'] },
  { label: 'Nightlife', emoji: '🌙', terms: ['nightlife', 'club', 'late night'] },
  { label: 'Shops', emoji: '🛒', terms: ['shop', 'store', 'supermarket', 'grocery', 'groceries', 'bakery', 'bakeries', 'off licence', 'off-licence', 'liquor', 'convenience', 'corner shop', 'mini market'] },
  { label: 'Retail', emoji: '🛍️', terms: ['retail', 'fashion', 'clothing', 'clothes', 'apparel', 'boutique', 'shoe', 'shoes', 'footwear', 'sportswear', 'department store', 'shopping'] },
  { label: 'Places of Interest', emoji: '🏛️', terms: [] },
];

const MAX_LOCAL_PARTNER_DISTANCE_METERS = Math.max(...LIVE_DISCOVERY_EXPANSION_RINGS_KM) * 1000;
const STAY_SEARCH_RADIUS_METERS = 8_000;
const FEED_BOTTOM_CLEARANCE = 410;

type LiveVenueResult = {
  id: string;
  name: string;
  address: string;
  fullAddress?: string;
  type: string;
  primaryType?: string;
  rating?: number;
  ratingCount?: number;
  price?: string;
  priceRange?: unknown;
  openNow?: boolean;
  openingHours?: string[];
  lat: number;
  lng: number;
  phone?: string;
  website?: string;
  menuLink?: string;
  mapsUri?: string;
  directionsLink?: string;
  photoAttribution?: string;
  photoName?: string;
  photoNames?: Array<{ name: string; attribution: string }>;
  photoCount?: number;
  primaryPhotoPath?: string;
  detailsDeferred?: boolean;
  distanceMeters?: number;
  types?: string[];
  hasMusic?: boolean;
  sourceQueries?: string[];
  categories?: DiscoveryCategory[];
  cachedAt?: number;
};

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
}

function normalizeLiveVenueResult(raw: unknown, query: string): LiveVenueResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const id = stringValue(record.id);
  const name = stringValue(record.name);
  const coordinate = normalizeMapCoordinate({ latitude: record.lat, longitude: record.lng });
  if (!id || !name || !coordinate) return null;

  const rating = finiteNumber(record.rating);
  const ratingCount = finiteNumber(record.ratingCount);
  const photoCount = finiteNumber(record.photoCount);
  const photoNames = Array.isArray(record.photoNames)
    ? record.photoNames.flatMap((value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
      const photo = value as Record<string, unknown>;
      const name = stringValue(photo.name);
      if (!/^places\/[^/]+\/photos\/[^/]+$/.test(name)) return [];
      return [{ name, attribution: stringValue(photo.attribution) }];
    }).slice(0, 10)
    : [];
  const openingHours = Array.isArray(record.openingHours)
    ? record.openingHours.map((value) => stringValue(value))
    : undefined;

  return {
    id,
    name,
    address: stringValue(record.address),
    fullAddress: stringValue(record.fullAddress) || undefined,
    type: stringValue(record.type) || 'Venue',
    primaryType: stringValue(record.primaryType) || undefined,
    rating,
    ratingCount,
    price: stringValue(record.price) || undefined,
    priceRange: record.priceRange,
    openNow: record.openNow === true,
    openingHours,
    lat: coordinate.latitude,
    lng: coordinate.longitude,
    phone: stringValue(record.phone) || undefined,
    website: stringValue(record.website) || undefined,
    menuLink: stringValue(record.menuLink) || undefined,
    mapsUri: stringValue(record.mapsUri) || undefined,
    directionsLink: stringValue(record.directionsLink) || undefined,
    photoAttribution: stringValue(record.photoAttribution) || undefined,
    photoName: stringValue(record.photoName) || photoNames[0]?.name || undefined,
    photoNames,
    photoCount,
    primaryPhotoPath: stringValue(record.primaryPhotoPath) || undefined,
    detailsDeferred: record.detailsDeferred === true,
    distanceMeters: finiteNumber(record.distanceMeters),
    types: stringArray(record.types),
    hasMusic: record.hasMusic === true,
    sourceQueries: [...new Set([...stringArray(record.sourceQueries), query])],
    categories: stringArray(record.categories) as DiscoveryCategory[],
    cachedAt: finiteNumber(record.cachedAt),
  };
}

type LiveDiscoveryState = 'loading' | 'ready' | 'permission-denied' | 'error';
type LiveDiscoveryFailureCode =
  | 'LOCATION-DENIED'
  | 'LOCATION-UNAVAILABLE'
  | 'CLIENT-RATE-LIMIT'
  | 'API-RATE-LIMIT'
  | 'API-FORBIDDEN'
  | 'API-NETWORK'
  | 'API-TIMEOUT'
  | 'API-RESPONSE'
  | 'API-QUOTA'
  | 'API-EMPTY'
  | 'FILTER-EMPTY';
type DiscoveryPageFailure = {
  code: Exclude<
    LiveDiscoveryFailureCode,
    'LOCATION-DENIED' | 'LOCATION-UNAVAILABLE' | 'API-EMPTY' | 'FILTER-EMPTY'
  >;
  status?: number;
};
type DiscoveryPage = {
  venues: LiveVenueResult[];
  nextPageToken?: string;
  failure?: DiscoveryPageFailure;
};
type ReserveDiscoveryRequest = (signal?: AbortSignal, background?: boolean) => Promise<boolean>;
type CategoryLoadResult = 'complete' | 'partial' | 'failed' | 'busy';
const DISCOVERY_REQUEST_WINDOW_MS = 60_000;
const DISCOVERY_REQUESTS_PER_WINDOW = 120;
const DISCOVERY_BACKGROUND_REQUESTS_PER_WINDOW = 24;
const DISCOVERY_BACKGROUND_PAUSE_MS = 750;
const NEARBY_CACHE_MAX_VENUES = 120;
const CACHE_REUSE_DISTANCE_METERS = 2_000;
const DISCOVERY_CACHE_TTL_MS = 30 * 60 * 1000;
const NEARBY_CACHE_KEY = 'panda-live-nearby-v1';
type NearbyCacheEntry = {
  savedAt: number;
  area: string;
  origin: { latitude: number; longitude: number };
  venues: Venue[];
};

async function readNearbyCache(): Promise<NearbyCacheEntry | null> {
  try {
    const raw = await AsyncStorage.getItem(NEARBY_CACHE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const value = parsed as Record<string, unknown>;
    const origin = normalizeMapCoordinate(value.origin);
    const savedAt = finiteNumber(value.savedAt);
    const area = stringValue(value.area);
    const cachedVenues = normalizeDiscoveryVenueList(value.venues)
      .map(withoutCachedGooglePhotoReferences);
    if (!origin || savedAt === undefined || !area || !cachedVenues.length
      || Date.now() - savedAt > DISCOVERY_CACHE_TTL_MS) return null;
    return { savedAt, area, origin, venues: cachedVenues };
  } catch {
    return null;
  }
}

async function writeNearbyCache(value: NearbyCacheEntry) {
  try {
    const compactVenues = [...value.venues]
      .sort((first, second) => Number(first.distanceMeters) - Number(second.distanceMeters))
      .slice(0, NEARBY_CACHE_MAX_VENUES)
      .map(withoutCachedGooglePhotoReferences);
    await AsyncStorage.setItem(NEARBY_CACHE_KEY, JSON.stringify({
      ...value,
      venues: compactVenues,
    }));
  } catch {
    // An unavailable device cache must never prevent live results.
  }
}
async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  init: RequestInit = {},
  transport: 'expo' | 'system' = 'expo',
) {
  const deadline = discoveryDeadline(init.signal ?? undefined, timeoutMs);
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  try {
    if (transport === 'system') {
      return await fetch(url, { ...init, headers, signal: deadline.signal });
    }
    return await expoFetch(url, {
      method: init.method,
      headers,
      body: init.body ?? undefined,
      signal: deadline.signal,
    });
  } finally {
    deadline.dispose();
  }
}

async function fetchLiveSearchPage(
  category: TopCategory,
  location: { lat: number; lng: number },
  cursor: LiveSearchCursor | undefined,
  reserveRequest: ReserveDiscoveryRequest,
  signal?: AbortSignal,
  background = false,
  queryOverride?: string,
): Promise<DiscoveryPage> {
  if (signal?.aborted) return { venues: [] };
  if (!await reserveRequest(signal, background)) {
    return signal?.aborted ? { venues: [] } : { venues: [], failure: { code: 'CLIENT-RATE-LIMIT' } };
  }
  const effectiveQuery = queryOverride ?? liveDiscoverySearchQuery(category);
  const startedAt = Date.now();
  try {
    const response = await fetchWithTimeout(
      `${PANDA_DISCOVERY_API}/api/panda-ai`,
      25_000,
      {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          venuesOnly: true,
          query: effectiveQuery,
          location,
          ...liveSearchRequest(cursor),
        }),
      },
      'system',
    );
    if (!response.ok) {
      return {
        venues: [],
        failure: {
          code: response.status === 503 ? 'API-QUOTA'
            : response.status === 429 ? 'API-RATE-LIMIT'
            : response.status === 401 || response.status === 403 ? 'API-FORBIDDEN'
            : 'API-RESPONSE',
          status: response.status,
        },
      };
    }

    const payload: unknown = await response.json();
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)
      || !Array.isArray((payload as Record<string, unknown>).venues)) {
      return { venues: [], failure: { code: 'API-RESPONSE', status: response.status } };
    }
    const body = payload as { venues: unknown[]; nextPageToken?: unknown };
    return {
      venues: body.venues.flatMap((venue) => {
        const normalized = normalizeLiveVenueResult(venue, effectiveQuery);
        return normalized ? [normalized] : [];
      }),
      nextPageToken: typeof body.nextPageToken === 'string' ? body.nextPageToken : undefined,
    };
  } catch (error) {
    return {
      venues: [],
      failure: {
        code: error instanceof Error && error.name === 'AbortError' ? 'API-TIMEOUT' : 'API-NETWORK',
      },
    };
  } finally {
    console.info('[Panda discovery]', JSON.stringify({
      stage: cursor ? 'next-page' : 'first-page',
      elapsedMs: Date.now() - startedAt,
      cancelled: signal?.aborted === true,
    }));
  }
}

async function fetchLiveSearchBatch(
  category: TopCategory,
  origin: { lat: number; lng: number },
  cursor: LiveSearchCursor | undefined,
  reserveRequest: ReserveDiscoveryRequest,
  signal?: AbortSignal,
  onPage?: (page: DiscoveryPage) => void,
  background = false,
): Promise<DiscoveryPage[]> {
  if (!cursor || cursor.pageToken || cursor.ringIndex < 0) {
    const page = await fetchLiveSearchPage(category, origin, cursor, reserveRequest, signal, background);
    onPage?.(page);
    return [page];
  }

  const centers = liveDiscoveryRingLocations(origin, cursor.ringIndex);
  if (!centers.length) return [];
  const results: DiscoveryPage[] = [];
  const RING_CONCURRENCY = 2;
  for (let index = 0; index < centers.length; index += RING_CONCURRENCY) {
    if (signal?.aborted) break;
    const chunk = centers.slice(index, index + RING_CONCURRENCY);
    const chunkPages = await Promise.all(chunk.map(async center => {
      const page = await fetchLiveSearchPage(category, center, undefined, reserveRequest, signal, background);
      onPage?.(page);
      return page;
    }));
    results.push(...chunkPages);
  }
  return results;
}

function distanceInMeters(
  origin: { latitude: number; longitude: number },
  destination: { latitude: number; longitude: number },
) {
  const earthRadius = 6_371_000;
  const toRadians = (degrees: number) => degrees * (Math.PI / 180);
  const latitudeDelta = toRadians(destination.latitude - origin.latitude);
  const longitudeDelta = toRadians(destination.longitude - origin.longitude);
  const a =
    Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(toRadians(origin.latitude))
      * Math.cos(toRadians(destination.latitude))
      * Math.sin(longitudeDelta / 2) ** 2;
  return Math.round(earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function poundPrice(value: unknown): '' | '£' | '££' | '£££' | '££££' {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const level = Math.max(0, Math.min(4, Math.round(value)));
    return level ? '£'.repeat(level) as '£' | '££' | '£££' | '££££' : '';
  }
  const text = String(value ?? '').trim();
  const signs = text.match(/£/g)?.length ?? 0;
  if (signs > 0) return '£'.repeat(Math.min(signs, 4)) as '£' | '££' | '£££' | '££££';
  const numeric = Number(text);
  return Number.isFinite(numeric) ? poundPrice(numeric) : '';
}

function venueAreaLabel(result: LiveVenueResult, fallbackArea: string): string {
  const raw = (result.address || result.fullAddress || '').trim();
  if (!raw) return fallbackArea;
  const parts = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !/^(uk|united kingdom)$/i.test(part));
  if (!parts.length) return fallbackArea;
  return parts.slice(0, 2).join(', ');
}

function liveVenueFromResult(
  result: LiveVenueResult,
  origin: { latitude: number; longitude: number },
  area: string,
): Venue {
  const venueArea = venueAreaLabel(result, area);
  const distanceMeters = distanceInMeters(origin, {
    latitude: result.lat,
    longitude: result.lng,
  });
  const distance =
    distanceMeters >= 1000 ? `${(distanceMeters / 1000).toFixed(1)} km` : `${Math.max(distanceMeters, 1)} m`;
  const todayIndex = (new Date().getDay() + 6) % 7;
  const todayHoursValue = result.openingHours?.[todayIndex];
  const todayHours = typeof todayHoursValue === 'string'
    ? todayHoursValue.replace(/^[^:]+:\s*/, '')
    : undefined;
  const mapsUri = result.directionsLink
    || result.mapsUri
    || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(result.name)}&query_place_id=${encodeURIComponent(result.id)}`;
  const classification = classifyGooglePlace({
    id: result.id,
    name: result.name,
    type: result.type,
    primaryType: result.primaryType,
    types: result.types,
    sourceQueries: result.sourceQueries,
    hasMusic: result.hasMusic,
  });

  return {
    id: result.id,
    name: result.name,
    neighborhood: venueArea,
    category: classification.primary,
    type: result.type,
    distance,
    walkingTime: distanceMeters ? `≈ ${estimatedWalkingMinutes(distanceMeters)} min walk` : 'Directions available',
    rating: Number.isFinite(result.rating) ? result.rating!.toFixed(1) : '',
    ratingCount: Number.isFinite(result.ratingCount) ? result.ratingCount! : 0,
    price: poundPrice(result.price),
    googlePriceRange: normalizeGooglePriceRange(result.priceRange),
    distanceMeters,
    description: `${result.type} · ${venueArea}.`,
    hours: result.cachedAt ? 'Saved place · hours may have changed' : todayHours ?? 'Live hours unavailable',
    openingHours: result.openingHours,
    feature: result.type,
    fullAddress: result.fullAddress || result.address,
    source: 'google_places',
    latitude: result.lat,
    longitude: result.lng,
    sourceAttribution: ['Google Maps', result.photoAttribution].filter(Boolean).join(' · '),
    openNow: result.openNow === true,
    cached: Boolean(result.cachedAt),
    website: result.website || result.menuLink || mapsUri,
    mapsUri,
    phone: result.phone ?? '',
    premium: false,
    banging: false,
    promoted: false,
    photoAttributions: result.photoAttribution ? [result.photoAttribution] : [],
    photoName: result.photoName,
    photoNames: result.photoNames,
    photoCount: Math.max(Number.isFinite(result.photoCount) ? result.photoCount! : 0, result.photoNames?.length ?? 0),
    detailsDeferred: result.detailsDeferred,
    discoveryCategories: classification.categories,
  };
}

function eligibleSearchPageVenues(
  results: LiveVenueResult[],
  origin: { latitude: number; longitude: number },
  area: string,
  category: TopCategory,
): Venue[] {
  return results.flatMap((result) => {
    if (!hasUsableSearchPageIdentity(result)) return [];
    const venue = liveVenueFromResult(result, origin, area);
    if (!matchesDiscoveryCategoryIsolation(venue, category)) return [];
    if (category === 'All') {
      return venue.category !== 'Place of Interest' ? [venue] : [];
    }
    if (category === 'Pubs' && !venue.discoveryCategories?.includes('Pubs')) return [];
    if (category === 'Stays' && !venue.discoveryCategories?.includes('Stays')) return [];
    if (category === 'Sports' && (venue.category === 'Place of Interest' || venue.category === 'Shop')) {
      return [];
    }
    if (category === 'Retail' && venue.category !== 'Shop') {
      return [];
    }
    if (category === 'Shops') {
      const isBakery = /\bbaker(?:y|ies)|patisserie\b/i.test(`${result.name} ${result.type} ${(result.types ?? []).join(' ')}`);
      if (venue.category !== 'Shop' && !isBakery) return [];
      const shopVenue: Venue = venue.category === 'Shop' ? venue : { ...venue, category: 'Shop' };
      return [tagSearchResultForCategory(shopVenue, category)];
    }
    if (category === 'Places of Interest') {
      if (venue.category === 'Shop') return [];
      const poiVenue: Venue = venue.category === 'Place of Interest' ? venue : { ...venue, category: 'Place of Interest' };
      return [tagSearchResultForCategory(poiVenue, category)];
    }
    // WAP trusts the selected Google query instead of re-filtering its results
    // through a second native-only category classifier.
    return [tagSearchResultForCategory(venue, category)];
  }).sort((first, second) => first.distanceMeters - second.distanceMeters);
}

function mergeIndexedVenuePages(existing: Venue[], incoming: Venue[]): Venue[] {
  const venuesById = new Map(existing.map((venue) => [venue.id, venue]));
  incoming.forEach((venue) => {
    const current = venuesById.get(venue.id);
    venuesById.set(venue.id, current
      ? {
          ...current,
          ...venue,
          premium: current.premium || venue.premium,
          banging: current.banging || venue.banging,
          promoted: current.promoted || venue.promoted,
          photoAttributions: venue.photoAttributions.length
            ? venue.photoAttributions
            : current.photoAttributions,
          discoveryCategories: [...new Set([
            ...(current.discoveryCategories ?? []),
            ...(venue.discoveryCategories ?? []),
          ])],
        }
      : venue);
  });
  return [...venuesById.values()];
}

type DiscoveryFeedRowProps = {
  item: Venue;
  saved: boolean;
  staysCategory: boolean;
  onOpenVenue: (venue: Venue) => void;
  onPrefetchVenue: (venue: Venue) => void;
  onToggleSaved: (venue: Venue) => void;
  onShareVenue: (venue: Venue) => void;
  onBookStay: (venue: Venue) => void;
  onOpenStayPhotos: (venue: Venue) => void;
  onOpenStay: (venue: Venue) => void;
};

const DiscoveryFeedRow = React.memo(function DiscoveryFeedRow({
  item,
  saved,
  staysCategory,
  onOpenVenue,
  onPrefetchVenue,
  onToggleSaved,
  onShareVenue,
  onBookStay,
  onOpenStayPhotos,
  onOpenStay,
}: DiscoveryFeedRowProps) {
  return (
    <View style={styles.listItem}>
      {staysCategory ? (
        <StaySuggestionRow
          venue={item}
          saved={saved}
          onToggleSaved={() => onToggleSaved(item)}
          onShare={() => onShareVenue(item)}
          onBook={() => onBookStay(item)}
          onOpenPhotos={() => onOpenStayPhotos(item)}
          onPress={() => onOpenStay(item)}
        />
      ) : (
        <SuggestionRow
          venue={item}
          saved={saved}
          onPressIn={() => onPrefetchVenue(item)}
          onToggleSaved={() => onToggleSaved(item)}
          onShare={() => onShareVenue(item)}
          onPress={() => onOpenVenue(item)}
        />
      )}
    </View>
  );
});

export default function DiscoverScreen() {
  const [categoryDayPart, setCategoryDayPart] = useState(discoveryDayPart);
  useFocusEffect(useCallback(() => {
    setCategoryDayPart(discoveryDayPart());
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') setCategoryDayPart(discoveryDayPart());
    });
    return () => listener.remove();
  }, []));
  const [bangingIsOpen, setBangingIsOpen] = useState(false);
  const [bangingOpenCycle, setBangingOpenCycle] = useState(0);
  const bangingOpenRef = useRef(false);
  const handleBangingOpenChange = useCallback((open: boolean) => {
    setBangingIsOpen(open);
    if (open && !bangingOpenRef.current) {
      setBangingOpenCycle(cycle => cycle + 1);
    }
    bangingOpenRef.current = open;
  }, []);
  const discoveryImpressions = useVenueImpressions('discovery', !bangingIsOpen);
  const discoveryViewabilityPairs = useRef([discoveryImpressions.presentationPair, discoveryImpressions]).current;
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    openPlanner,
    plannerRequest,
    plannerIds,
    plannerVenues,
    plannerLocation,
    plannerPrice,
    plannerLockedStops,
    plannerLocationData,
    plannerMorningOption,
  } = useLocalSearchParams<{
    openPlanner?: string;
    plannerRequest?: string;
    plannerIds?: string;
    plannerVenues?: string;
    plannerLocation?: string;
    plannerPrice?: string;
    plannerLockedStops?: string;
    plannerLocationData?: string;
    plannerMorningOption?: string;
  }>();
  const plannerMode =
    openPlanner === 'morning' || openPlanner === 'lunch' || openPlanner === 'night' ? openPlanner : undefined;
  const currentTimeMode = getPandaTimeMode();
  const { isSaved, toggleSaved } = useSavedVenues();
  const {
    coordinates,
    liveArea,
    liveVenues,
    locationStatus,
    refreshLocation,
    setLiveArea,
    setLiveVenues,
  } = useLiveVenues();
  const [category, setCategory] = useState<TopCategory>('All');
  const [staySearchResults, setStaySearchResults] = useState<Venue[] | null>(null);
  const [staySearchLoading, setStaySearchLoading] = useState(false);
  const [staySearchMessage, setStaySearchMessage] = useState<string | null>(null);
  const [staySearchFallbackUrl, setStaySearchFallbackUrl] = useState<string | null>(null);
  const [staySearchFailure, setStaySearchFailure] = useState<string | null>(null);
  const [staySearchInput, setStaySearchInput] = useState<StaySearchInput>(() => {
    const checkin = new Date();
    checkin.setDate(checkin.getDate() + 1);
    const checkout = new Date(checkin);
    checkout.setDate(checkout.getDate() + 1);
    const toInput = (date: Date) => date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
    return { checkin: toInput(checkin), checkout: toInput(checkout), adults: 2 };
  });
  const [staySearchLocation, setStaySearchLocation] = useState('');
  const [deviceCountryCode, setDeviceCountryCode] = useState('GB');
  const staySearchSessionId = useRef('stay-' + Date.now().toString() + '-' + Math.random().toString(36).slice(2, 10));
  const staySearchRequestId = useRef(0);
  const staySearchAbortController = useRef<AbortController | null>(null);
  const activeCategoryRef = useRef<TopCategory>(category);
  activeCategoryRef.current = category;
  const [priceFilter, setPriceFilter] = useState<'Any price' | '£' | '££' | '£££' | '££££'>('Any price');
  const [sortBy, setSortBy] = useState<'Nearest' | 'Top rated'>('Nearest');
  const [openFilter, setOpenFilter] = useState<'price' | 'sort' | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [liveDiscoveryState, setLiveDiscoveryState] = useState<LiveDiscoveryState>('loading');
  const [partners, setPartners] = useState<{ tiers: Record<string, string>; venues: Venue[] }>({ tiers: {}, venues: [] });
  const [bangingSupplement, setBangingSupplement] = useState<Venue[]>([]);
  const [bangingStatus, setBangingStatus] = useState('Finding luxury venues…');
  const [bangingRefreshTick, setBangingRefreshTick] = useState(0);
  const bangingOrigin = useRef('');
  const [bangingPremiumJourneys, setBangingPremiumJourneys] = useState<Record<string, {
    bangingTransitMinutes: number; bangingVerifiedAt: number;
  }>>({});
  const [rotationWindow, setRotationWindow] = useState(() => {
    const clock = bangingClock();
    return `${clock.day}:${clock.slot}`;
  });
  const [liveDiscoveryFailure, setLiveDiscoveryFailure] = useState<LiveDiscoveryFailureCode | null>(null);
  const [cachedNearbyAt, setCachedNearbyAt] = useState<number | null>(null);
  const [categoryLoading, setCategoryLoading] = useState<DiscoveryCategory | null>(null);
  const [feedPageFailure, setFeedPageFailure] = useState<LiveDiscoveryFailureCode | null>(null);
  const [feedPageLoading, setFeedPageLoading] = useState<TopCategory | null>(null);
  const [initialBatchLoading, setInitialBatchLoading] = useState(false);
  const loadedCategories = useRef(new Set<TopCategory>());
  const feedCursors = useRef(new Map<TopCategory, LiveSearchCursor>());
  const feedExhausted = useRef(new Set<TopCategory>());
  const feedVenueIds = useRef(new Map<TopCategory, Set<string>>());
  const preloadedCategoryVenues = useRef(new Map<DiscoveryCategory, Venue[]>());
  const liveLoadInFlight = useRef(false);
  const freshResultsLoaded = useRef(false);
  const displayedOrigin = useRef<{ latitude: number; longitude: number } | null>(null);
  const categoryLoadInFlight = useRef(false);
  const foregroundDiscovery = useRef(new DiscoveryRequestLane());
  const backgroundDiscovery = useRef(new DiscoveryRequestLane());
  const initialDiscovery = useRef(new DiscoveryRequestLane());
  const automaticPages = useRef(new Map<TopCategory, number>());
  const feedListMeasurements = useRef({ contentHeight: 0, viewportHeight: 0 });
  const lastDiscoveryEndRequestAt = useRef(0);
  const discoveryGeneration = useRef(0);
  const liveVenuesRef = useRef(liveVenues);
  liveVenuesRef.current = liveVenues;
  const pendingCategorySelection = useRef(new LatestDiscoverySelection<DiscoveryCategory>());
  const discoveryMounted = useRef(true);
  const loadExpandedCategoryRef = useRef<
    ((
      selectedCategory: DiscoveryCategory,
      background?: boolean,
      backgroundRequest?: AbortController,
      firstPageOnly?: boolean,
    ) => Promise<CategoryLoadResult>) | null
  >(null);
  const resumePendingCategoryLoad = useCallback(() => {
    if (!discoveryMounted.current || categoryLoadInFlight.current || liveLoadInFlight.current) return;
    const nextCategory = pendingCategorySelection.current.take(false);
    if (!nextCategory || activeCategoryRef.current !== nextCategory) return;
    setTimeout(() => {
      if (discoveryMounted.current && activeCategoryRef.current === nextCategory) {
        void loadExpandedCategoryRef.current?.(nextCategory, false, undefined, true);
      }
    }, 0);
  }, []);
  const discoveryRequestTimes = useRef<Array<{ timestamp: number; background: boolean }>>([]);
  const reserveDiscoveryRequest = useCallback(async (signal?: AbortSignal, background = false) => {
    while (!signal?.aborted) {
      const now = Date.now();
      const recent = discoveryRequestTimes.current.filter(
        (request) => now - request.timestamp < DISCOVERY_REQUEST_WINDOW_MS,
      );
      discoveryRequestTimes.current = recent;
      const backgroundCount = recent.filter((request) => request.background).length;
      if (
        recent.length < DISCOVERY_REQUESTS_PER_WINDOW
        && (!background || backgroundCount < DISCOVERY_BACKGROUND_REQUESTS_PER_WINDOW)
      ) {
        discoveryRequestTimes.current.push({ timestamp: now, background });
        return true;
      }

      const limitingRequests = background && backgroundCount >= DISCOVERY_BACKGROUND_REQUESTS_PER_WINDOW
        ? recent.filter((request) => request.background)
        : recent;
      const waitMs = Math.max(
        1,
        (limitingRequests[0]?.timestamp ?? now) + DISCOVERY_REQUEST_WINDOW_MS - now + 1,
      );
      const aborted = await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (wasAborted: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal?.removeEventListener('abort', onAbort);
          resolve(wasAborted);
        };
        const timer = setTimeout(() => finish(false), waitMs);
        const onAbort = () => finish(true);
        signal?.addEventListener('abort', onAbort, { once: true });
        if (signal?.aborted) finish(true);
      });
      if (aborted) return false;
    }
    return false;
  }, []);
  const bangingFallbackCandidates = useMemo(() => buildBangingFallbackCandidates(
    liveVenues,
    venues.filter(venue => venue.banging && !venue.premium && !venue.promoted && !isIsolatedDiscoveryVenue(venue)),
    coordinates,
    new Set(Object.keys(partners.tiers)),
  ).filter(venue => !isIsolatedDiscoveryVenue(venue)), [liveVenues, coordinates?.latitude, coordinates?.longitude, partners.tiers]);
  const bangingFallbackRef = useRef(bangingFallbackCandidates);
  bangingFallbackRef.current = bangingFallbackCandidates;

  useEffect(() => {
    if (locationStatus === 'permission-denied' || locationStatus === 'unavailable') return;
    let mounted = true;
    void (async () => {
      const cached = await readNearbyCache();
      if (!cached || !mounted || freshResultsLoaded.current) return;
      let reference = coordinates;
      if (!reference && Platform.OS !== 'web') {
        try {
          const permission = await Location.getForegroundPermissionsAsync();
          if (!permission.granted) return;
          const lastKnown = await Location.getLastKnownPositionAsync({ maxAge: 120_000 });
          if (lastKnown) {
            reference = { latitude: lastKnown.coords.latitude, longitude: lastKnown.coords.longitude };
          }
        } catch {
          return;
        }
      }
      if (!reference || distanceInMeters(cached.origin, reference) > CACHE_REUSE_DISTANCE_METERS
        || !mounted || freshResultsLoaded.current) return;
      const cachedVenues = cached.venues
        .filter((venue) => venue.source !== 'openstreetmap' && !venue.id.startsWith('osm:'));
      if (!cachedVenues.length) return;
      feedVenueIds.current.set('All', new Set(cachedVenues.map((venue) => venue.id)));
      displayedOrigin.current = cached.origin;
      setLiveArea(cached.area);
      setLiveVenues(cachedVenues.map((venue) => ({ ...venue, cached: true })));
      setCachedNearbyAt(cached.savedAt);
    })();
    return () => { mounted = false; };
  }, [coordinates?.latitude, coordinates?.longitude, locationStatus, setLiveArea, setLiveVenues]);
  const loadLiveVenues = useCallback(async (requestPermission: boolean) => {
    if (liveLoadInFlight.current) return;
    liveLoadInFlight.current = true;
    const requestController = initialDiscovery.current.begin();
    let located = false;
    const generation = discoveryGeneration.current + 1;
    discoveryGeneration.current = generation;
    setLiveDiscoveryState('loading');
    setInitialBatchLoading(true);
    setLiveDiscoveryFailure(null);
    loadedCategories.current.clear();
    automaticPages.current.clear();
    feedCursors.current.clear();
    feedExhausted.current.clear();
    preloadedCategoryVenues.current.clear();
    const previousAllPageIds = feedVenueIds.current.get('All');
    feedVenueIds.current.clear();
    if (previousAllPageIds) feedVenueIds.current.set('All', previousAllPageIds);
    try {
      const location = requestPermission || !coordinates
        ? await refreshLocation(requestPermission)
        : { status: 'ready' as const, coordinates };
      if (location.status !== 'ready') {
        const denied = location.status === 'permission-denied';
        setLiveDiscoveryFailure(denied ? 'LOCATION-DENIED' : 'LOCATION-UNAVAILABLE');
        setLiveDiscoveryState(denied ? 'permission-denied' : 'error');
        return;
      }

      located = true;
      if (!initialDiscovery.current.isCurrent(requestController)) return;
      const origin = {
        latitude: location.coordinates.latitude,
        longitude: location.coordinates.longitude,
      };
      let baseVenues = liveVenuesRef.current;
      if (displayedOrigin.current
        && distanceInMeters(displayedOrigin.current, origin) > CACHE_REUSE_DISTANCE_METERS) {
        setLiveVenues([]);
        baseVenues = [];
        setCachedNearbyAt(null);
        setLiveArea('');
        displayedOrigin.current = null;
        feedVenueIds.current.clear();
      }
      let area = 'your location';
      let published = false;
      // The area label is optional. Never hold live venues behind geocoding.
      void (async () => { try {
        const addresses = await Location.reverseGeocodeAsync({
          latitude: location.coordinates.latitude,
          longitude: location.coordinates.longitude,
        });
        const address = addresses[0];
        if (typeof address?.isoCountryCode === 'string' && /^[A-Za-z]{2}$/.test(address.isoCountryCode)) {
          setDeviceCountryCode(address.isoCountryCode.toUpperCase());
        }
        const broadArea = address?.district || address?.subregion || address?.city || address?.region;
        const postcodeArea = address?.postalCode?.split(/\s+/)[0];
        area =
          broadArea && !/^(greater london|london)$/i.test(broadArea)
            ? broadArea
            : postcodeArea || broadArea || area;
        if (published && discoveryGeneration.current === generation) setLiveArea(area);
      } catch {
        // A device geocoder failure must not block coordinate-based venue discovery.
      } })();

      const locationPayload = {
        lat: location.coordinates.latitude,
        lng: location.coordinates.longitude,
      };
      setFeedPageFailure(null);
      const firstSearchPage = await fetchLiveSearchPage(
        'All',
        locationPayload,
        undefined,
        reserveDiscoveryRequest,
        requestController.signal,
      );
      if (discoveryGeneration.current !== generation || !initialDiscovery.current.isCurrent(requestController)) return;
      if (firstSearchPage.failure) {
        setLiveDiscoveryFailure(firstSearchPage.failure.code);
        setLiveDiscoveryState('error');
        return;
      }

      let firstPageVenues = eligibleSearchPageVenues(
        firstSearchPage.venues,
        origin,
        area,
        'All',
      );
      const allVenueIds = new Set(feedVenueIds.current.get('All') ?? []);
      firstPageVenues = mergeLimitedSearchResults(
        [],
        firstPageVenues,
        allVenueIds,
        LIVE_DISCOVERY_CATEGORY_LIMIT,
      );
      let cursor = advanceLiveSearchCursor({ ringIndex: -1 }, firstSearchPage.nextPageToken);
      feedVenueIds.current.set('All', new Set(allVenueIds));
      if (firstPageVenues.length) {
        setLiveArea(area);
        setLiveVenues(mergeIndexedVenuePages(baseVenues, firstPageVenues));
        displayedOrigin.current = origin;
        freshResultsLoaded.current = true;
        setCachedNearbyAt(null);
        setLiveDiscoveryState('ready');
        published = true;
      }
      let fallbackFailure: DiscoveryPageFailure | undefined;
      let pagesLoaded = 1;
      const publishExpandedPage = (page: DiscoveryPage) => {
        if (
          page.failure
          || discoveryGeneration.current !== generation
          || !initialDiscovery.current.isCurrent(requestController)
        ) return;
        const incoming = eligibleSearchPageVenues(page.venues, origin, area, 'All');
        firstPageVenues = mergeLimitedSearchResults(
          firstPageVenues,
          incoming,
          allVenueIds,
          LIVE_DISCOVERY_CATEGORY_LIMIT,
        );
        feedVenueIds.current.set('All', new Set(allVenueIds));
        if (firstPageVenues.length) {
          setLiveVenues(mergeIndexedVenuePages(baseVenues, firstPageVenues));
        }
      };
      while (shouldContinueLiveDiscoveryBatch(
        allVenueIds.size,
        pagesLoaded,
        cursor,
        LIVE_DISCOVERY_INITIAL_BATCH_TARGET,
      )) {
        const usedExpansionRing = cursor!.ringIndex >= 0 && !cursor!.pageToken;
        const pageBatch = await fetchLiveSearchBatch(
          'All',
          locationPayload,
          cursor,
          reserveDiscoveryRequest,
          requestController.signal,
          publishExpandedPage,
        );
        if (discoveryGeneration.current !== generation || !initialDiscovery.current.isCurrent(requestController)) return;
        const successfulPages = pageBatch.filter(page => !page.failure);
        const failures = pageBatch.map(page => page.failure).filter(
          (failure): failure is DiscoveryPageFailure => Boolean(failure),
        );
        const stopFailure = failures.find(failure => (
          failure.code === 'API-QUOTA'
          || failure.code === 'API-RATE-LIMIT'
          || failure.code === 'CLIENT-RATE-LIMIT'
        )) ?? (successfulPages.length === 0 ? failures[0] : undefined);
        if (stopFailure && successfulPages.length === 0) {
          fallbackFailure = stopFailure;
          break;
        }
        if (stopFailure) {
          fallbackFailure = stopFailure;
          break;
        }
        cursor = advanceLiveSearchCursor(
          cursor!,
          usedExpansionRing ? undefined : pageBatch[0]?.nextPageToken,
          usedExpansionRing,
        );
        pagesLoaded += pageBatch.length;
        feedVenueIds.current.set('All', new Set(allVenueIds));
        if (firstPageVenues.length) {
          setLiveVenues(mergeIndexedVenuePages(baseVenues, firstPageVenues));
        }
      }
      if (fallbackFailure && !firstPageVenues.length) {
        setLiveDiscoveryFailure(fallbackFailure.code);
        setLiveDiscoveryState('error');
        return;
      }
      if (allVenueIds.size >= LIVE_DISCOVERY_MAX_CATEGORY_RESULTS || !hasMoreLiveSearch(cursor)) {
        feedCursors.current.delete('All');
        feedExhausted.current.add('All');
      } else {
        feedCursors.current.set('All', cursor!);
      }
      loadedCategories.current.add('All');
      setLiveArea(area);
      const mergedFirstPage = mergeIndexedVenuePages(baseVenues, firstPageVenues);
      feedVenueIds.current.set('All', new Set(allVenueIds));
      setLiveVenues(mergedFirstPage);
      displayedOrigin.current = origin;
      freshResultsLoaded.current = true;
      setCachedNearbyAt(null);
      setLiveDiscoveryState('ready');
      published = true;
      if (fallbackFailure) setFeedPageFailure(fallbackFailure.code);
      void writeNearbyCache({
        savedAt: Date.now(),
        area,
        origin,
        venues: mergedFirstPage,
      });
      return;
    } catch {
      if (initialDiscovery.current.isCurrent(requestController)) {
        setLiveDiscoveryFailure('API-RESPONSE');
        setLiveDiscoveryState('error');
      }
    } finally {
      initialDiscovery.current.finish(requestController);
      setInitialBatchLoading(false);
      liveLoadInFlight.current = false;
      if (requestController.signal.aborted && located && discoveryGeneration.current === generation) {
        setLiveDiscoveryState('ready');
      }
      resumePendingCategoryLoad();
    }
  }, [coordinates, refreshLocation, reserveDiscoveryRequest, resumePendingCategoryLoad, setLiveArea, setLiveVenues]);

  const loadExpandedCategory = useCallback(async (
    selectedCategory: DiscoveryCategory,
    background = false,
    backgroundRequest?: AbortController,
    firstPageOnly = false,
  ): Promise<CategoryLoadResult> => {
    if (!coordinates) {
      if (!background && activeCategoryRef.current === selectedCategory) setCategoryLoading(null);
      return 'failed';
    }
    if (background && activeCategoryRef.current !== 'All') return 'partial';
    if (!background) backgroundDiscovery.current.cancel();

    const categoryIds = feedVenueIds.current.get(selectedCategory) ?? new Set(
      liveVenuesRef.current
        .filter((venue) => venue.source !== 'openstreetmap'
          && !venue.id.startsWith('osm:')
          && venue.discoveryCategories?.includes(selectedCategory))
        .sort((a, b) => Number(a.distanceMeters) - Number(b.distanceMeters))
        .slice(0, LIVE_DISCOVERY_CATEGORY_LIMIT)
        .map((venue) => venue.id),
    );
    feedVenueIds.current.set(selectedCategory, new Set(categoryIds));
    let cursor = feedCursors.current.get(selectedCategory);
    if (categoryIds.size >= LIVE_DISCOVERY_CATEGORY_LIMIT || feedExhausted.current.has(selectedCategory)) {
      loadedCategories.current.add(selectedCategory);
      if (!background && activeCategoryRef.current === selectedCategory) setCategoryLoading(null);
      return 'complete';
    }
    if (loadedCategories.current.has(selectedCategory) && !cursor) {
      if (!background && activeCategoryRef.current === selectedCategory) setCategoryLoading(null);
      return 'complete';
    }
    if (categoryLoadInFlight.current || liveLoadInFlight.current) {
      if (background) return 'busy';
      pendingCategorySelection.current.request(selectedCategory);
      if (activeCategoryRef.current === selectedCategory) setCategoryLoading(selectedCategory);
      return 'busy';
    }

    categoryLoadInFlight.current = true;
    const requestLane = background ? backgroundDiscovery.current : foregroundDiscovery.current;
    const requestController = background
      ? backgroundRequest ?? backgroundDiscovery.current.begin()
      : foregroundDiscovery.current.begin();
    const generation = discoveryGeneration.current;
    const isCurrent = () =>
      discoveryGeneration.current === generation && requestLane.isCurrent(requestController);
    if (activeCategoryRef.current === selectedCategory) setCategoryLoading(selectedCategory);
    if (!background && activeCategoryRef.current === selectedCategory) setFeedPageFailure(null);

    const locationPayload = { lat: coordinates.latitude, lng: coordinates.longitude };
    const preloadedForCategory = preloadedCategoryVenues.current.get(selectedCategory) ?? [];
    let eligible = mergeIndexedVenuePages(
      liveVenuesRef.current.filter((venue) => categoryIds.has(venue.id)),
      preloadedForCategory,
    );
    let pagesLoaded = 0;
    const saveCursor = () => {
      feedVenueIds.current.set(selectedCategory, new Set(categoryIds));
      if (hasMoreLiveSearch(cursor)) {
        feedCursors.current.set(selectedCategory, cursor!);
      } else {
        feedCursors.current.delete(selectedCategory);
        feedExhausted.current.add(selectedCategory);
      }
    };
    const publishEligible = () => {
      if (!eligible.length) return;
      if (background) {
        // Keep background-warmed results off React state until the user selects the category.
        preloadedCategoryVenues.current.set(selectedCategory, eligible);
        return;
      }
      preloadedCategoryVenues.current.delete(selectedCategory);
      setLiveVenues(mergeIndexedVenuePages(liveVenuesRef.current, eligible));
    };
    try {
      if (!cursor) {
        const supplementalQueries = liveDiscoverySupplementalQueries(selectedCategory, locationPayload);
        const [page, ...supplementalPages] = await Promise.all([
          fetchLiveSearchPage(
            selectedCategory,
            locationPayload,
            undefined,
            reserveDiscoveryRequest,
            requestController.signal,
            background,
          ),
          ...supplementalQueries.map((extraQuery) => fetchLiveSearchPage(
            selectedCategory,
            locationPayload,
            undefined,
            reserveDiscoveryRequest,
            requestController.signal,
            background,
            extraQuery,
          )),
        ]);
        if (!isCurrent()) return 'partial';
        if (page.failure && supplementalPages.every((extraPage) => extraPage.failure)) {
          if (!background && activeCategoryRef.current === selectedCategory) {
            setFeedPageFailure(page.failure.code);
            setLiveDiscoveryFailure(page.failure.code);
          }
          return 'failed';
        }
        const combinedFirstVenues = [
          ...(page.failure ? [] : page.venues),
          ...supplementalPages.flatMap((extraPage) => (extraPage.failure ? [] : extraPage.venues)),
        ];
        eligible = mergeLimitedSearchResults(
          eligible,
          eligibleSearchPageVenues(combinedFirstVenues, coordinates, liveArea || 'your location', selectedCategory),
          categoryIds,
          LIVE_DISCOVERY_CATEGORY_LIMIT,
        );
        cursor = advanceLiveSearchCursor({ ringIndex: -1 }, page.nextPageToken);
        pagesLoaded = 1 + supplementalPages.length;
        saveCursor();
        publishEligible();
      }

      let fallbackFailure: DiscoveryPageFailure | undefined;
      while (!firstPageOnly && shouldContinueLiveDiscoveryBatch(
        categoryIds.size,
        pagesLoaded,
        cursor,
        LIVE_DISCOVERY_INITIAL_BATCH_TARGET,
      )) {
        const usedExpansionRing = cursor!.ringIndex >= 0 && !cursor!.pageToken;
        const pageBatch = await fetchLiveSearchBatch(
          selectedCategory,
          locationPayload,
          cursor,
          reserveDiscoveryRequest,
          requestController.signal,
          undefined,
          background,
        );
        if (!isCurrent()) {
          saveCursor();
          return 'partial';
        }
        const successfulPages = pageBatch.filter((nextPage) => !nextPage.failure);
        const failures = pageBatch.flatMap((nextPage) => nextPage.failure ? [nextPage.failure] : []);
        const stopFailure = failures.find((failure) => (
          failure.code === 'API-QUOTA'
          || failure.code === 'API-RATE-LIMIT'
          || failure.code === 'CLIENT-RATE-LIMIT'
        )) ?? (successfulPages.length === 0 ? failures[0] : undefined);
        if (stopFailure && successfulPages.length === 0) {
          fallbackFailure = stopFailure;
          break;
        }
        eligible = mergeLimitedSearchResults(
          eligible,
          successfulPages.flatMap((nextPage) => eligibleSearchPageVenues(
            nextPage.venues,
            coordinates,
            liveArea || 'your location',
            selectedCategory,
          )),
          categoryIds,
          LIVE_DISCOVERY_CATEGORY_LIMIT,
        );
        if (stopFailure) {
          fallbackFailure = stopFailure;
          break;
        }
        cursor = advanceLiveSearchCursor(
          cursor!,
          usedExpansionRing ? undefined : pageBatch[0]?.nextPageToken,
          usedExpansionRing,
        );
        pagesLoaded += pageBatch.length;
        saveCursor();
        publishEligible();
      }

      saveCursor();
      if (firstPageOnly) {
        publishEligible();
        const complete = categoryIds.size >= LIVE_DISCOVERY_CATEGORY_LIMIT || !hasMoreLiveSearch(cursor);
        if (complete) loadedCategories.current.add(selectedCategory);
        return complete ? 'complete' : 'partial';
      }
      if (fallbackFailure) {
        if (!background && activeCategoryRef.current === selectedCategory) {
          setFeedPageFailure(fallbackFailure.code);
          setLiveDiscoveryFailure(fallbackFailure.code);
        }
        return 'failed';
      }
      loadedCategories.current.add(selectedCategory);
      publishEligible();
      return categoryIds.size >= LIVE_DISCOVERY_CATEGORY_LIMIT || !hasMoreLiveSearch(cursor)
        ? 'complete'
        : 'partial';
    } catch {
      if (!background && isCurrent() && activeCategoryRef.current === selectedCategory) {
        setFeedPageFailure('API-RESPONSE');
      }
      saveCursor();
      return 'failed';
    } finally {
      if (!background) foregroundDiscovery.current.finish(requestController);
      categoryLoadInFlight.current = false;
      if (activeCategoryRef.current === selectedCategory) setCategoryLoading(null);
      if (!background) resumePendingCategoryLoad();
    }
  }, [coordinates, liveArea, reserveDiscoveryRequest, resumePendingCategoryLoad, setLiveVenues]);

  loadExpandedCategoryRef.current = loadExpandedCategory;

  const loadMoreFeed = useCallback(async () => {
    const selectedCategory = category;
    const cursor = feedCursors.current.get(selectedCategory);
    const categoryIds = feedVenueIds.current.get(selectedCategory) ?? new Set<string>();
    const targetCount = nextLiveDiscoveryBatchTarget(categoryIds.size);
    if (categoryIds.size >= LIVE_DISCOVERY_MAX_CATEGORY_RESULTS || targetCount <= categoryIds.size) {
      feedCursors.current.delete(selectedCategory);
      feedExhausted.current.add(selectedCategory);
      return;
    }
    if (
      !coordinates
      || !cursor
      || feedExhausted.current.has(selectedCategory)
      || categoryLoadInFlight.current
      || liveLoadInFlight.current
    ) {
      return;
    }
    categoryLoadInFlight.current = true;
    const requestController = foregroundDiscovery.current.begin();
    setFeedPageLoading(selectedCategory);
    setFeedPageFailure(null);
    const generation = discoveryGeneration.current;
    try {
      let nextCursor: LiveSearchCursor | undefined = cursor;
      let eligible: Venue[] = [];
      let failure: DiscoveryPageFailure | undefined;
      let pagesLoaded = 0;
      const publishMorePage = (page: DiscoveryPage) => {
        if (
          page.failure
          || discoveryGeneration.current !== generation
          || !foregroundDiscovery.current.isCurrent(requestController)
        ) return;
        const pageVenues = eligibleSearchPageVenues(
          page.venues,
          coordinates,
          liveArea || 'your location',
          selectedCategory,
        );
        eligible = mergeLimitedSearchResults(
          eligible,
          pageVenues,
          categoryIds,
          targetCount,
        );
        feedVenueIds.current.set(selectedCategory, new Set(categoryIds));
        if (eligible.length) {
          setLiveVenues(mergeIndexedVenuePages(liveVenuesRef.current, eligible));
        }
      };
      while (shouldContinueLiveDiscoveryBatch(
        categoryIds.size,
        pagesLoaded,
        nextCursor,
        targetCount,
      )) {
        const usedExpansionRing = nextCursor!.ringIndex >= 0 && !nextCursor!.pageToken;
        const pageBatch = await fetchLiveSearchBatch(
          selectedCategory,
          { lat: coordinates.latitude, lng: coordinates.longitude },
          nextCursor,
          reserveDiscoveryRequest,
          requestController.signal,
          publishMorePage,
        );
        if (discoveryGeneration.current !== generation || !foregroundDiscovery.current.isCurrent(requestController)) return;
        const successfulPages = pageBatch.filter(page => !page.failure);
        const failures = pageBatch.map(page => page.failure).filter(
          (pageFailure): pageFailure is DiscoveryPageFailure => Boolean(pageFailure),
        );
        const stopFailure = failures.find(pageFailure => (
          pageFailure.code === 'API-QUOTA'
          || pageFailure.code === 'API-RATE-LIMIT'
          || pageFailure.code === 'CLIENT-RATE-LIMIT'
        )) ?? (successfulPages.length === 0 ? failures[0] : undefined);
        if (stopFailure && successfulPages.length === 0) {
          failure = stopFailure;
          break;
        }
        if (stopFailure) {
          failure = stopFailure;
          break;
        }
        nextCursor = advanceLiveSearchCursor(
          nextCursor!,
          usedExpansionRing ? undefined : pageBatch[0]?.nextPageToken,
          usedExpansionRing,
        );
        pagesLoaded += pageBatch.length;
        feedVenueIds.current.set(selectedCategory, new Set(categoryIds));
      }
      feedVenueIds.current.set(selectedCategory, new Set(categoryIds));
      if (categoryIds.size >= LIVE_DISCOVERY_MAX_CATEGORY_RESULTS || !hasMoreLiveSearch(nextCursor)) {
        feedCursors.current.delete(selectedCategory);
        feedExhausted.current.add(selectedCategory);
      } else {
        feedCursors.current.set(selectedCategory, nextCursor!);
      }
      if (failure) {
        setFeedPageFailure(failure.code);
        return;
      }
      const merged = mergeIndexedVenuePages(liveVenuesRef.current, eligible);
      setLiveVenues(merged);
      if (selectedCategory === 'All' && eligible.length) {
        void writeNearbyCache({
          savedAt: Date.now(),
          area: liveArea || 'your location',
          origin: { latitude: coordinates.latitude, longitude: coordinates.longitude },
          venues: merged,
        });
      }
    } catch {
      if (foregroundDiscovery.current.isCurrent(requestController)) setFeedPageFailure('API-RESPONSE');
    } finally {
      foregroundDiscovery.current.finish(requestController);
      categoryLoadInFlight.current = false;
      setFeedPageLoading((current) => current === selectedCategory ? null : current);
      resumePendingCategoryLoad();
    }
  }, [category, coordinates, liveArea, reserveDiscoveryRequest, resumePendingCategoryLoad, setLiveVenues]);

  const requestMoreDiscoveryAtEnd = useCallback(() => {
    const selectedCategory = category;
    if (selectedCategory === 'Stays' && (staySearchResults !== null || staySearchLoading || staySearchLocation.trim())) return;
    if (!feedCursors.current.has(selectedCategory) || categoryLoadInFlight.current || liveLoadInFlight.current) return;
    const now = Date.now();
    if (now - lastDiscoveryEndRequestAt.current < 500) return;
    lastDiscoveryEndRequestAt.current = now;
    void loadMoreFeed();
  }, [category, loadMoreFeed, staySearchLoading, staySearchLocation, staySearchResults]);

  const maybeFillShortDiscoveryList = useCallback(() => {
    const { contentHeight, viewportHeight } = feedListMeasurements.current;
    const busy = categoryLoadInFlight.current || liveLoadInFlight.current;
    if (!shouldLoadMoreDiscoveryPage({
      distanceFromEnd: contentHeight - viewportHeight,
      viewportHeight,
      hasCursor: feedCursors.current.has(category),
      busy,
    })) return;
    requestMoreDiscoveryAtEnd();
  }, [category, requestMoreDiscoveryAtEnd]);

  const selectCategory = useCallback((nextCategory: TopCategory) => {
    if (nextCategory !== category) {
      foregroundDiscovery.current.cancel();
      if (nextCategory !== 'All') initialDiscovery.current.cancel();
    }
    if (nextCategory === 'All') pendingCategorySelection.current.clear();
    if (nextCategory !== 'All') {
      const warmed = preloadedCategoryVenues.current.get(nextCategory);
      if (warmed?.length) {
        preloadedCategoryVenues.current.delete(nextCategory);
        setLiveVenues(mergeIndexedVenuePages(liveVenuesRef.current, warmed));
      } else if (!feedVenueIds.current.has(nextCategory)) {
        const cachedIds = liveVenuesRef.current
          .filter(venue => venue.source !== 'openstreetmap'
            && !venue.id.startsWith('osm:')
            && venue.discoveryCategories?.includes(nextCategory))
          .sort((a, b) => Number(a.distanceMeters) - Number(b.distanceMeters))
          .slice(0, LIVE_DISCOVERY_CATEGORY_LIMIT)
          .map(venue => venue.id);
        if (cachedIds.length) feedVenueIds.current.set(nextCategory, new Set(cachedIds));
      }
    }
    if (nextCategory !== 'Stays' && category === 'Stays') {
      staySearchAbortController.current?.abort();
      staySearchAbortController.current = null;
      staySearchRequestId.current += 1;
      setStaySearchResults(null);
      setStaySearchMessage(null);
      setStaySearchFallbackUrl(null);
      setStaySearchFailure(null);
      setStaySearchLoading(false);
    }
    activeCategoryRef.current = nextCategory;
    setCategory(nextCategory);
    if (nextCategory !== 'All') {
      setFeedPageFailure(null);
      setCategoryLoading(nextCategory);
      void loadExpandedCategory(nextCategory, false, undefined, true);
    } else {
      setCategoryLoading(null);
    }
  }, [category, loadExpandedCategory, setLiveVenues]);

  const searchStayAvailability = useCallback(async (search: StaySearchInput) => {
    staySearchAbortController.current?.abort();
    const searchController = new AbortController();
    staySearchAbortController.current = searchController;
    const requestId = ++staySearchRequestId.current;
    setStaySearchInput(search);
    const hasSelectedCoordinates = Number.isFinite(search.latitude) && Number.isFinite(search.longitude);
    const hasNamedLocation = Boolean(search.location?.trim());
    const selectedCoordinates = hasSelectedCoordinates
      ? { latitude: search.latitude as number, longitude: search.longitude as number }
      : hasNamedLocation ? null : coordinates;
    const area = search.location?.trim()
      || (liveArea && !/^(nearby|your location)$/i.test(liveArea) ? liveArea : 'London');
    const countryCode = /^[A-Za-z]{2}$/.test(search.countryCode ?? '')
      ? (search.countryCode as string).toUpperCase()
      : deviceCountryCode;
    setStaySearchLocation(area);
    setStaySearchFallbackUrl(expediaSearchUrl(area, search));
    setStaySearchMessage(`Searching hotels in ${area} and checking live room rates…`);
    setStaySearchFailure(null);
    setStaySearchResults([]);
    setStaySearchLoading(true);
    if (!selectedCoordinates) {
      setStaySearchFailure('location_unavailable');
      setStaySearchMessage('Location is not available yet. Enable location or choose a city.');
      setStaySearchLoading(false);
      if (staySearchAbortController.current === searchController) {
        staySearchAbortController.current = null;
      }
      return;
    }

    let directoryVenues: Venue[] = [];
    let offerVenues: Venue[] = [];
    let offerFailure: string | null = null;
    const publishResults = () => {
      if (requestId === staySearchRequestId.current) {
        setStaySearchResults(mergeStaySearchResults(directoryVenues, offerVenues));
      }
    };
    const origin = { lat: selectedCoordinates.latitude, lng: selectedCoordinates.longitude };
    const queries = stayPropertySearchQueries(area);
    const offerSearch = fetchLiveStayOffers(PANDA_RUNTIME_API, {
        ...search,
        location: area,
        latitude: selectedCoordinates.latitude,
        longitude: selectedCoordinates.longitude,
        radiusKm: STAY_SEARCH_RADIUS_METERS / 1000,
        currency: stayCurrencyForCountry(countryCode),
        countryCode,
        sessionId: staySearchSessionId.current,
      }, fetch, searchController.signal).then(offers => {
        offerVenues = mapStayOffersToVenues(offers);
        publishResults();
      }).catch(error => {
        offerFailure = String((error as { code?: unknown } | null)?.code ?? 'expedia_unavailable');
        publishResults();
      });

    let directoryFailure: string | null = null;
    try {
      const result = await collectStayPropertyPages(queries, async (query, pageToken) => {
        const page = await fetchLiveSearchPage(
          'Stays',
          origin,
          pageToken ? { ringIndex: -1, pageToken } : undefined,
          reserveDiscoveryRequest,
          searchController.signal,
          false,
          query,
        );
        const queryRank = queries.indexOf(query);
        const localVenues = eligibleSearchPageVenues(
          page.venues,
          { latitude: selectedCoordinates.latitude, longitude: selectedCoordinates.longitude },
          area,
          'Stays',
        ).flatMap(venue => {
          if (!Number.isFinite(venue.latitude) || !Number.isFinite(venue.longitude)) return [];
          const distanceMeters = distanceInMeters(
            { latitude: selectedCoordinates.latitude, longitude: selectedCoordinates.longitude },
            { latitude: venue.latitude!, longitude: venue.longitude! },
          );
          if (distanceMeters > STAY_SEARCH_RADIUS_METERS) return [];
          return [{ ...venue, distanceMeters, staySearchRelevance: queryRank }];
        });
        return {
          venues: localVenues,
          nextPageToken: page.nextPageToken,
          failure: page.failure,
        };
      }, {
        limit: LIVE_DISCOVERY_CATEGORY_LIMIT,
        maxPagesPerQuery: 3,
        onPage: venues => {
          directoryVenues = venues;
          publishResults();
        },
      });
      directoryVenues = result.venues;
      const firstFailure = result.failures.find(failure => failure && typeof failure === 'object');
      directoryFailure = firstFailure
        ? String((firstFailure as { code?: unknown }).code ?? 'hotel_search_unavailable')
        : null;
      publishResults();
    } catch {
      directoryFailure = 'hotel_search_unavailable';
    }

    await offerSearch;
    if (requestId !== staySearchRequestId.current) return;
    const results = mergeStaySearchResults(directoryVenues, offerVenues);
    setStaySearchResults(results);
    setStaySearchFailure(results.length ? offerFailure : offerFailure || directoryFailure || 'no_hotels_found');
    setStaySearchMessage(results.length
      ? offerVenues.length
        ? `Hotels and live room rates near ${area}.`
        : offerFailure === 'expedia_not_configured'
          ? `Hotels near ${area}. Live prices are not connected yet; booking options stay inside Panda.`
          : `Hotels near ${area}. Live rates are unavailable right now; booking options stay inside Panda.`
      : `No hotels were found near ${area}. Try another area or dates.`);
    setStaySearchLoading(false);
    if (staySearchAbortController.current === searchController) {
      staySearchAbortController.current = null;
    }
  }, [coordinates, deviceCountryCode, liveArea, reserveDiscoveryRequest]);
  useEffect(() => {
    if (category === 'All' && liveDiscoveryState === 'ready' && !loadedCategories.current.has('All')) {
      void loadLiveVenues(false);
    } else if (
      category !== 'All'
      && liveDiscoveryState === 'ready'
      && !loadedCategories.current.has(category)
      && !categoryLoadInFlight.current
      && !liveLoadInFlight.current
    ) {
      void loadExpandedCategory(category, false, undefined, true);
    }
  }, [category, liveDiscoveryState, loadExpandedCategory, loadLiveVenues]);

  useEffect(() => {
    const cursor = feedCursors.current.get(category);
    if (liveDiscoveryState !== 'ready' || !loadedCategories.current.has(category)) return;
    if (!shouldFillDiscovery({
      count: feedVenueIds.current.get(category)?.size ?? 0,
      busy: categoryLoadInFlight.current || liveLoadInFlight.current,
      hasCursor: Boolean(cursor),
      exhausted: feedExhausted.current.has(category),
      attempts: automaticPages.current.get(category) ?? 0,
      retryAt: feedPageFailure ? Number.POSITIVE_INFINITY : 0,
      providerPage: Boolean(cursor?.pageToken),
    })) return;
    automaticPages.current.set(category, (automaticPages.current.get(category) ?? 0) + 1);
    void loadMoreFeed();
  }, [category, liveDiscoveryState, categoryLoading, feedPageLoading, liveVenues, feedPageFailure, loadMoreFeed]);

  useEffect(() => {
    discoveryMounted.current = true;
    return () => {
      discoveryMounted.current = false;
      pendingCategorySelection.current.clear();
      foregroundDiscovery.current.cancel();
      initialDiscovery.current.cancel();
      staySearchAbortController.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (locationStatus === 'ready') {
      void loadLiveVenues(false);
    }
  }, [loadLiveVenues, locationStatus]);

  useEffect(() => {
    if (locationStatus === 'permission-denied') {
      setLiveDiscoveryFailure('LOCATION-DENIED');
      setLiveDiscoveryState('permission-denied');
      if (cachedNearbyAt !== null) {
        setLiveVenues([]);
        setLiveArea('');
        setCachedNearbyAt(null);
        displayedOrigin.current = null;
      }
    } else if (locationStatus === 'unavailable') {
      setLiveDiscoveryFailure('LOCATION-UNAVAILABLE');
      setLiveDiscoveryState('error');
      if (cachedNearbyAt !== null) {
        setLiveVenues([]);
        setLiveArea('');
        setCachedNearbyAt(null);
        displayedOrigin.current = null;
      }
    }
  }, [cachedNearbyAt, locationStatus, setLiveArea, setLiveVenues]);

  useEffect(() => {
    const timer = setInterval(() => {
      const clock = bangingClock();
      setRotationWindow(`${clock.day}:${clock.slot}`);
      setBangingRefreshTick(value => value + 1);
    }, 60_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!coordinates) return;
    const controller = new AbortController();
    void loadPartnerVenues(coordinates, controller.signal)
      .then(setPartners)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          console.warn('[Panda discovery] Partner placements unavailable:', error);
        }
      });
    return () => controller.abort();
  }, [coordinates?.latitude, coordinates?.longitude, rotationWindow]);

  useEffect(() => {
    if (!coordinates) {
      setBangingStatus('Turn on location to find nearby Banging spots.');
      return;
    }
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const originKey = `${coordinates.latitude.toFixed(4)}:${coordinates.longitude.toFixed(4)}`;
    if (bangingOrigin.current !== originKey) {
      bangingOrigin.current = originKey;
      setBangingSupplement(bangingFallbackRef.current);
      setBangingPremiumJourneys({});
      setBangingStatus(bangingFallbackRef.current.length
        ? 'Showing nearby picks while the full selection refreshes'
        : 'Finding luxury venues…');
    }
    const premiumIds = partners.venues
      .filter(venue => venue.banging && venue.premium)
      .map(venue => venue.id);
    void getBangingAreaResults(coordinates, premiumIds).then(body => {
      if (!active) return;
      setBangingPremiumJourneys(body.premiumJourneys);
      const additional = body.results.flatMap(result => {
        const venue = venueFromSearchResult(result, 'Nearby');
        const meters = distanceBetween(coordinates, venue);
        if (meters === null) return [];
        return [{
          ...venue,
          neighborhood: result.neighborhood || venue.fullAddress.split(',').slice(-2).join(',').trim() || 'Nearby',
          luxurySource: result.luxurySource,
          bangingTransitMinutes: result.bangingTransitMinutes,
          bangingVerifiedAt: result.bangingVerifiedAt,
          distanceMeters: meters,
          distance: meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`,
          walkingTime: `${result.bangingTransitMinutes} min by public transport`,
          promoted: false,
          premium: false,
          banging: true,
        }];
      }).filter(venue => !partners.tiers[venue.id] && !isIsolatedDiscoveryVenue(venue) && isOrganicBangingVenue(venue)
        && Number.isFinite(venue.distanceMeters));
      const combined = mergeBangingOrganicResults(additional, bangingFallbackRef.current, 40);
      setBangingSupplement(combined);
      setBangingStatus(combined.length >= 40 || body.complete
        ? ''
        : combined.length
          ? `Showing ${combined.length} nearby picks while the full selection refreshes`
          : 'Limited verified luxury choices in this area');
    }).catch((error: unknown) => {
      if (!active) return;
      console.warn('[Panda Banging] Wider lookup unavailable:', error);
      setBangingSupplement(bangingFallbackRef.current);
      setBangingStatus(bangingFallbackRef.current.length
        ? `Showing ${bangingFallbackRef.current.length} nearby picks while refreshing`
        : 'Banging selection is refreshing · try again shortly');
      retryTimer = setTimeout(() => setBangingRefreshTick(tick => tick + 1), 65_000);
    });
    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [coordinates?.latitude, coordinates?.longitude, partners.venues, partners.tiers, rotationWindow, bangingRefreshTick]);

  const orderedCategories = useMemo(() => {
    return orderDiscoveryCategories(categories, categoryDayPart);
  }, [categoryDayPart]);

  const safeLiveVenues = useMemo(() => normalizeDiscoveryVenueList(liveVenues), [liveVenues]);
  const safePartnerVenues = useMemo(
    () => normalizeDiscoveryVenueList(partners?.venues),
    [partners?.venues],
  );
  const hasDeferredListings = safeLiveVenues.some(venue => venue.detailsDeferred === true);
  const filteredVenues = useMemo(() => {
    const pageIds = feedVenueIds.current.get(category);
    const livePageVenues = selectLivePageVenues(category, pageIds, safeLiveVenues);
    const partnerPageVenues = safePartnerVenues.filter(venue => {
      if (!Number.isFinite(venue.distanceMeters)
        || Number(venue.distanceMeters) > MAX_LOCAL_PARTNER_DISTANCE_METERS) return false;
      if (!matchesDiscoveryCategoryIsolation(venue, category)) return false;
      if (category === 'All') return venue.category !== 'Place of Interest';
      const classification = classifyGooglePlace({
        id: venue.id,
        name: venue.name,
        type: venue.type,
        primaryType: venue.type,
      });
      return classification.categories.includes(category);
    });
    const categoryPageVenues = mergeIndexedVenuePages(livePageVenues, partnerPageVenues);
    const result = categoryPageVenues.filter((venue) => {
      const matchesCategory =
        category === 'All'
          ? matchesDiscoveryCategoryIsolation(venue, category) && venue.category !== 'Place of Interest'
          : matchesDiscoveryCategoryIsolation(venue, category)
            && (venue.discoveryCategories?.includes(category) === true
              || classifyGooglePlace({
                id: venue.id,
                name: venue.name,
                type: venue.type,
                primaryType: venue.type,
              }).categories.includes(category));
      const matchesPrice = hasDeferredListings || priceFilter === 'Any price' || poundPrice(venue.price) === priceFilter;
      return matchesCategory && matchesPrice;
    });
    return interleavePromotions(result.sort((a, b) =>
      hasDeferredListings || sortBy === 'Nearest'
        ? Number(a.distanceMeters) - Number(b.distanceMeters)
        : Number.parseFloat(b.rating) - Number.parseFloat(a.rating),
    ));
  }, [category, safeLiveVenues, safePartnerVenues, priceFilter, sortBy, hasDeferredListings]);

  const displayedVenues = useMemo(() => {
    if (category !== 'Stays') return filteredVenues;
    if (staySearchResults === null) return staySearchLocation.trim() ? [] : filteredVenues;
    const results = [...staySearchResults];
    return results.sort((a, b) => {
      const hotelClassDifference = (Number(b.hotelStarRating) || 0) - (Number(a.hotelStarRating) || 0);
      if (hotelClassDifference) return hotelClassDifference;
      const relevanceA = Number.isFinite(a.staySearchRelevance) ? Number(a.staySearchRelevance) : Number.MAX_SAFE_INTEGER;
      const relevanceB = Number.isFinite(b.staySearchRelevance) ? Number(b.staySearchRelevance) : Number.MAX_SAFE_INTEGER;
      const relevanceDifference = relevanceA - relevanceB;
      if (relevanceDifference) return relevanceDifference;
      return sortBy === 'Nearest'
        ? Number(a.distanceMeters) - Number(b.distanceMeters)
        : (Number.parseFloat(b.rating) || 0) - (Number.parseFloat(a.rating) || 0);
    });
  }, [category, filteredVenues, sortBy, staySearchLocation, staySearchResults]);
  const stayProviderArea = staySearchLocation.trim()
    || (liveArea && !/^(nearby|your location)$/i.test(liveArea)
      ? liveArea
      : coordinates
        ? `${coordinates.latitude}, ${coordinates.longitude}`
        : 'London');

  const openDiscoveryVenue = useCallback((item: Venue) => {
    router.push({
      pathname: '/venue/[id]',
      params: {
        id: item.id,
        venueData: JSON.stringify(withVenueActivityContext(item, 'discovery')),
        plannerLocation: liveArea,
      },
    });
  }, [liveArea, router]);
  const prefetchDiscoveryVenue = useCallback((item: Venue) => {
    router.prefetch({ pathname: '/venue/[id]', params: { id: item.id } });
  }, [router]);
  const toggleVenueSaved = useCallback((item: Venue) => toggleSaved(item), [toggleSaved]);
  const shareVenue = useCallback((item: Venue) => {
    router.push({ pathname: '/panda-me', params: { shareVenueData: JSON.stringify(item) } });
  }, [router]);
  const bookStay = useCallback((item: Venue) => {
    const destination = stayBookingDestination(item, staySearchInput);
    if (destination.source === 'expedia_rate') {
      router.push({
        pathname: '/stay/search',
        params: { provider: 'expedia', url: destination.url, title: 'View live room offer' },
      });
      return;
    }
    if (item.source === 'google_places' || destination.source === 'property_website') {
      const venueForBooking = destination.source === 'property_website'
        ? { ...item, website: destination.url }
        : item;
      const stayArea = [item.name, item.fullAddress || item.neighborhood].filter(Boolean).join(', ');
      router.push({
        pathname: '/venue/[id]/reservation',
        params: {
          id: item.id,
          venueData: JSON.stringify(venueForBooking),
          stayMode: '1',
          expediaFallbackUrl: expediaSearchUrl(stayArea, staySearchInput),
        },
      });
      return;
    }
    router.push({
      pathname: '/stay/search',
      params: { provider: 'expedia', url: destination.url, title: 'Find booking options' },
    });
  }, [router, staySearchInput]);
  const openStayPhotos = useCallback((item: Venue) => {
    rememberStayPhotoVenue(item);
    router.push({ pathname: '/stay/photos/[id]', params: { id: item.id } });
  }, [router]);
  const openStay = useCallback((item: Venue) => {
    rememberStayPhotoVenue(item);
    router.push({ pathname: '/stay/[id]', params: { id: item.id } });
  }, [router]);

  const isLiveCategoryLoading = category !== 'All'
    && (categoryLoading === category || feedPageLoading === category);
  const isDiscoveryRequestActive = initialBatchLoading
    || isLiveCategoryLoading
    || feedPageLoading === category;
  const isSavedNearbyFallback = category === 'All'
    && cachedNearbyAt !== null
    && !loadedCategories.current.has('All');
  const hasLiveResultsForSelectedCategory = category === 'All'
    ? liveVenues.length > 0
    : liveVenues.some((venue) => venue.discoveryCategories?.includes(category));
  const showEmptyLiveRetry = liveDiscoveryState === 'ready'
    && loadedCategories.current.has(category)
    && !isDiscoveryRequestActive
    && displayedVenues.length === 0
    && !hasLiveResultsForSelectedCategory;
  const liveStatusText = category === 'Stays' && staySearchLoading
    ? `Checking live availability in ${staySearchLocation || liveArea || 'your area'}…`
    : category === 'Stays' && staySearchResults !== null
      ? staySearchResults.length
        ? `Live room rates · ${staySearchResults.length} stays for selected dates`
        : 'No live rooms found for selected dates'
      : category === 'Stays' && staySearchLocation.trim()
        ? `Search stays in ${staySearchLocation.trim()}`
        : liveDiscoveryState === 'loading'
    ? displayedVenues.length
      ? `Showing ${isSavedNearbyFallback ? 'saved' : 'recent'} places near ${liveArea} · updating…`
      : category === 'All' ? 'Connecting to live places near you…' : `Searching live ${category} places…`
    : liveDiscoveryState === 'ready'
      ? showEmptyLiveRetry
        ? `No live ${category === 'All' ? 'places' : category} found near ${liveArea}`
        : category === 'All' && initialBatchLoading
          ? `Live near ${liveArea} · ${displayedVenues.length} places · finding more nearby…`
          : isLiveCategoryLoading
            ? `Searching live ${category} places…`
            : category !== 'All' && feedPageFailure
              ? `Live ${category} update failed · ${feedPageFailure}`
              : isSavedNearbyFallback
                ? `Saved nearby places · ${displayedVenues.length} places · hours may have changed`
                : `Live ${category === 'All' ? `near ${liveArea}` : category} · ${displayedVenues.length} places`
      : liveVenues.length
        ? `Showing last results · live update failed (${liveDiscoveryFailure ?? 'UNKNOWN'})`
        : liveDiscoveryState === 'permission-denied'
          ? 'Location is off · no venue catalogue substituted'
          : 'Live places could not load · no venue catalogue substituted';
  const discoveryStatusText = liveStatusText;

  const bangingRotationIdentity = `${coordinates?.latitude.toFixed(4) ?? 'unlocated'}:${coordinates?.longitude.toFixed(4) ?? 'unlocated'}:${bangingOpenCycle}`;
  const bangingVenues = useMemo(() => rotateBanging([
    ...partners.venues.filter(venue => venue.banging && !isIsolatedDiscoveryVenue(venue)).map(venue => ({
      ...venue,
      ...bangingPremiumJourneys[venue.id],
    })),
    ...bangingSupplement.filter(venue => !partners.tiers[venue.id] && !isIsolatedDiscoveryVenue(venue)).map(venue => ({
      ...venue,
      promoted: false,
      premium: false,
      banging: true,
    })),
  ], new Date(), bangingRotationIdentity), [
    partners,
    bangingSupplement,
    bangingPremiumJourneys,
    rotationWindow,
    bangingRefreshTick,
    bangingRotationIdentity,
  ]);
  useVenueResultAppearances(displayedVenues, 'discovery', !bangingIsOpen,
    `${discoveryGeneration.current}:${category}:${priceFilter}:${sortBy}`);

  const onRefresh = async () => {
    foregroundDiscovery.current.cancel();
    setRefreshing(true);
    await loadLiveVenues(true);
    setRefreshing(false);
  };

  const submitSearch = () => {
    const query = searchQuery.trim();
    if (!query) return;
    router.push({ pathname: '/ai', params: { prompt: query } });
  };

  const topPadding = Platform.OS === 'web' ? 78 : insets.top + 14;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.fixedHeader, { backgroundColor: colors.ivory, paddingTop: topPadding }]}>
        <BambooBackdrop colors={colors} />
        <View style={styles.headerRow}>
          <PandaWordmark width={150} height={40} />
          <Pressable
            testID="time-planner-shortcut"
            accessibilityLabel={`Plan my ${currentTimeMode}`}
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/', params: { openPlanner: currentTimeMode } })}
            style={({ pressed }) => [
              styles.modePill,
              { backgroundColor: colors.honeySoft, borderColor: colors.goldLine },
              pressed && styles.pressed,
            ]}
          >
            <View style={[styles.modeDot, { backgroundColor: colors.honey }]} />
            <Text style={[styles.modeText, { color: colors.honeyInk }]}>
              {getPandaTimeEmoji(currentTimeMode)} Plan my {getPandaTimeLabel(currentTimeMode)}
            </Text>
          </Pressable>
        </View>
        <View style={[styles.search, { backgroundColor: colors.card }]}>
          <Feather name="search" size={19} color={colors.green700} />
          <TextInput
            testID="venue-search"
            accessibilityLabel="Search places, cuisines, or a spot by name"
            returnKeyType="search"
            onChangeText={setSearchQuery}
            onSubmitEditing={submitSearch}
            placeholder="Search places, cuisines, a spot by name"
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
            value={searchQuery}
          />
          <Pressable
            testID="venue-search-submit"
            accessibilityLabel="Search with Panda AI"
            accessibilityRole="button"
            disabled={!searchQuery.trim()}
            onPress={submitSearch}
            style={({ pressed }) => [styles.searchSubmit, pressed && styles.pressed]}
          >
            <Feather
              name="arrow-up-right"
              size={17}
              color={searchQuery.trim() ? colors.green700 : colors.border}
            />
          </Pressable>
        </View>
        <View style={styles.topCategoriesHeader}>
          <View style={[styles.sectionAccent, { backgroundColor: colors.green600 }]} />
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Top categories</Text>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categories}
          decelerationRate="fast"
        >
          <Pressable
            accessibilityLabel="See OpenTable’s verified New restaurant selection"
            accessibilityRole="button"
            onPress={() => router.push('/new-restaurants')}
            style={styles.categoryItem}
            testID="discover-new-restaurants"
          >
            <View style={[styles.categoryIcon, { backgroundColor: colors.mint100, borderColor: colors.border }]}>
              <Feather name="star" size={22} color={colors.green700} />
            </View>
            <Text numberOfLines={1} style={[styles.categoryLabel, { color: colors.mutedForeground }]}>New</Text>
          </Pressable>
          {orderedCategories.map((item) => {
            const active = item.label === category;
              const greenTints = [colors.secondary, colors.mint100, colors.openBackground, colors.muted] as const;
              const tintIndex = orderedCategories.findIndex((categoryItem) => categoryItem.label === item.label);
              const inactiveTint = greenTints[tintIndex % greenTints.length];
            return (
              <Pressable
                key={item.label}
                testID={`category-${item.label.toLowerCase().replace(/\s+/g, '-')}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => selectCategory(item.label)}
                style={({ pressed }) => [styles.categoryItem, pressed && styles.pressed]}
              >
                <View
                  style={[
                    styles.categoryIcon,
                    {
                      backgroundColor: active ? colors.honeySoft : inactiveTint,
                      borderColor: active ? colors.goldLine : colors.border,
                    },
                  ]}
                >
                  {item.icon ? (
                    <Ionicons name={item.icon} size={22} color={active ? colors.honeyInk : colors.green700} />
                  ) : (
                    <Text style={styles.categoryEmoji}>{item.emoji}</Text>
                  )}
                </View>
                <Text
                  numberOfLines={1}
                  style={[styles.categoryLabel, { color: active ? colors.honeyInk : colors.mutedForeground }]}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      <FlatList
        viewabilityConfigCallbackPairs={discoveryViewabilityPairs}
        style={styles.feed}
        data={displayedVenues}
        keyExtractor={(item) => item.id}
        numColumns={1}
        initialNumToRender={8}
        maxToRenderPerBatch={12}
        updateCellsBatchingPeriod={24}
        removeClippedSubviews={false}
        windowSize={11}
        onLayout={(event) => {
          feedListMeasurements.current.viewportHeight = event.nativeEvent.layout.height;
          maybeFillShortDiscoveryList();
        }}
        onContentSizeChange={(_, height) => {
          feedListMeasurements.current.contentHeight = Math.max(0, height - FEED_BOTTOM_CLEARANCE);
          maybeFillShortDiscoveryList();
        }}
        onScroll={(event) => {
          const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
          const contentHeight = Math.max(0, contentSize.height - FEED_BOTTOM_CLEARANCE);
          const distanceFromEnd = contentHeight - contentOffset.y - layoutMeasurement.height;
          if (shouldLoadMoreDiscoveryPage({
            distanceFromEnd,
            viewportHeight: layoutMeasurement.height,
            hasCursor: feedCursors.current.has(category),
            busy: categoryLoadInFlight.current || liveLoadInFlight.current,
          })) requestMoreDiscoveryAtEnd();
        }}
        scrollEventThrottle={64}
        onEndReached={requestMoreDiscoveryAtEnd}
        onEndReachedThreshold={1.1}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.green700}
            colors={[colors.green700]}
          />
        }
        contentContainerStyle={styles.feedContent}
        ListHeaderComponent={
          <View style={styles.suggestionsHeader}>
            <View style={styles.liveStatusRow}>
              {liveDiscoveryState === 'loading' || isDiscoveryRequestActive ? (
                <ActivityIndicator size="small" color={colors.goldDeep} accessibilityLabel="Loading nearby places" />
              ) : (
                <View
                  style={[
                    styles.liveStatusDot,
                    { backgroundColor: colors.green600 },
                  ]}
                />
              )}
              <Text style={[styles.liveStatusText, { color: category === 'Stays' ? colors.goldDeep : colors.mutedForeground }]}>
                {discoveryStatusText}
              </Text>
              {showEmptyLiveRetry ? (
                <Pressable
                  accessibilityLabel={'Retry ' + (category === 'All' ? 'nearby places' : category)}
                  accessibilityRole="button"
                  onPress={() => {
                    if (category === 'All') void loadLiveVenues(true);
                    else void loadExpandedCategory(category);
                  }}
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  <Text style={[styles.liveRetryText, { color: colors.green700 }]}>Retry</Text>
                </Pressable>
              ) : liveDiscoveryState === 'permission-denied' || liveDiscoveryState === 'error' ? (
                <Pressable
                  accessibilityLabel="Retry live nearby places"
                  accessibilityRole="button"
                  onPress={() => void loadLiveVenues(true)}
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  <Text style={[styles.liveRetryText, { color: colors.green700 }]}>Retry</Text>
                </Pressable>
              ) : category !== 'All' && feedPageFailure ? (
                <Pressable
                  accessibilityLabel={`Retry ${category} places`}
                  accessibilityRole="button"
                  onPress={() => void loadExpandedCategory(category)}
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  <Text style={[styles.liveRetryText, { color: colors.green700 }]}>Retry</Text>
                </Pressable>
              ) : null}
            </View>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionTitleRow}>
                <View style={[styles.sectionAccent, { backgroundColor: colors.green600 }]} />
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>
                    {category === 'All' ? 'Suggestions' : category}
                </Text>
              </View>
              <View style={[styles.filterRow, hasDeferredListings && { display: 'none' }]}>
                <FilterDropdown
                  testID="price-filter"
                  label="price"
                  value={priceFilter}
                  options={['Any price', '£', '££', '£££', '££££']}
                  open={openFilter === 'price'}
                  onToggle={() => setOpenFilter((current) => (current === 'price' ? null : 'price'))}
                  onChange={(value) => {
                    setPriceFilter(value as typeof priceFilter);
                    setOpenFilter(null);
                  }}
                />
                <FilterDropdown
                  testID="sort-filter"
                  label="sort"
                  value={sortBy}
                  options={['Nearest', 'Top rated']}
                  open={openFilter === 'sort'}
                  onToggle={() => setOpenFilter((current) => (current === 'sort' ? null : 'sort'))}
                  onChange={(value) => {
                    setSortBy(value as typeof sortBy);
                    setOpenFilter(null);
                  }}
                />
              </View>
            </View>
            {category === 'Stays' ? (
              <View style={styles.staysSearchContent}>
                <StaySearchPanel
                  locationLabel={liveArea}
                  initialSearchLocation={staySearchLocation}
                  currentCoordinates={coordinates ? { latitude: coordinates.latitude, longitude: coordinates.longitude } : null}
                  currentCountryCode={deviceCountryCode}
                  onLocationChange={(location) => {
                    staySearchAbortController.current?.abort();
                    staySearchAbortController.current = null;
                    staySearchRequestId.current += 1;
                    setStaySearchLocation(location);
                    setStaySearchResults(null);
                    setStaySearchMessage(null);
                    setStaySearchFailure(null);
                    setStaySearchFallbackUrl(null);
                    setStaySearchLoading(false);
                  }}
                  onSearchContextChange={setStaySearchInput}
                  loading={staySearchLoading}
                  message={staySearchMessage}
                  onSearch={searchStayAvailability}
                />
                <View style={styles.stayProviderRow}>
                  <Pressable
                    testID="expedia-stays-search"
                    accessibilityRole="button"
                    accessibilityLabel={`Browse Expedia hotels and stays near ${stayProviderArea}`}
                    onPress={() => router.push({
                      pathname: '/stay/search',
                      params: {
                        provider: 'expedia',
                        url: staySearchFallbackUrl || expediaSearchUrl(stayProviderArea, staySearchInput),
                        title: 'Search Expedia stays',
                      },
                    })}
                    style={({ pressed }) => [
                      styles.stayProviderCard,
                      { backgroundColor: colors.green800 },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons name="bed-outline" size={17} color="#FFFFFF" />
                    <View style={styles.stayProviderCopy}>
                      <Text style={styles.stayProviderEyebrow}>EXPEDIA</Text>
                      <Text numberOfLines={1} style={styles.stayProviderTitle}>Hotels and stays</Text>
                      <Text numberOfLines={1} style={styles.stayProviderArea}>{stayProviderArea}</Text>
                    </View>
                    <Ionicons name="arrow-forward" size={15} color="#FFFFFF" />
                  </Pressable>
                  <Pressable
                    testID="airbnb-stays-search"
                    accessibilityRole="button"
                    accessibilityLabel={`Browse Airbnb homes and rooms near ${stayProviderArea}`}
                    onPress={() => router.push({
                      pathname: '/stay/search',
                      params: {
                        provider: 'airbnb',
                        url: airbnbSearchUrl(stayProviderArea, staySearchInput),
                        title: 'Search Airbnb stays',
                      },
                    })}
                    style={({ pressed }) => [
                      styles.stayProviderCard,
                      { backgroundColor: colors.goldSoft },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Ionicons name="home-outline" size={17} color={colors.goldDeep} />
                    <View style={styles.stayProviderCopy}>
                      <Text style={[styles.stayProviderEyebrow, { color: colors.goldDeep }]}>AIRBNB</Text>
                      <Text numberOfLines={1} style={[styles.stayProviderTitle, { color: colors.ink }]}>Homes and rooms</Text>
                      <Text numberOfLines={1} style={[styles.stayProviderArea, { color: colors.muted }]}>{stayProviderArea}</Text>
                    </View>
                    <Ionicons name="arrow-forward" size={15} color={colors.goldDeep} />
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <DiscoveryFeedRow
            item={item}
            saved={isSaved(item.id)}
            staysCategory={category === 'Stays'}
            onOpenVenue={openDiscoveryVenue}
            onPrefetchVenue={prefetchDiscoveryVenue}
            onToggleSaved={toggleVenueSaved}
            onShareVenue={shareVenue}
            onBookStay={bookStay}
            onOpenStayPhotos={openStayPhotos}
            onOpenStay={openStay}
          />
        )}
        ListEmptyComponent={
          <View style={[styles.empty, { backgroundColor: colors.card }]}>
            {category === 'Stays' && staySearchLoading ? (
              <>
                <ActivityIndicator color={colors.goldDeep} size="small" />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Searching hotels in {staySearchLocation.trim() || liveArea || 'your selected area'}</Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>Finding nearby hotels and checking live room availability for your dates.</Text>
              </>
            ) : category === 'Stays' && staySearchResults === null && staySearchLocation.trim() ? (
              <>
                <Ionicons name="bed-outline" size={28} color={colors.goldDeep} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Search stays in {staySearchLocation.trim()}</Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>Choose your dates and guests, then tap Search stays to see properties in this location.</Text>
              </>
            ) : category === 'Stays' && staySearchResults !== null && staySearchResults.length === 0 ? (
              <>
                <Ionicons name="bed-outline" size={28} color={colors.goldDeep} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  {staySearchFailure === 'location_unavailable'
                    ? 'Choose a location for your hotel search'
                    : staySearchFailure === 'expedia_not_configured'
                      ? 'No hotels found in this area'
                      : staySearchFailure ? 'Hotel search could not load' : 'No hotels found in this area'}
                </Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                  {staySearchFailure === 'expedia_not_configured'
                    ? 'Panda found no local hotel listings, and live Expedia prices are not connected yet. Try another area or dates.'
                    : staySearchMessage || 'Try different dates or search another location.'}
                </Text>
              </>
            ) : liveDiscoveryState === 'loading' || categoryLoading === category ? (
              <>
                <ActivityIndicator color={colors.green700} size="small" />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  {categoryLoading === category ? `Finding ${category.toLowerCase()} places` : 'Finding live places'}
                </Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                  {categoryLoading === category
                    ? 'Showing the nearest results first while Panda widens the area.'
                    : 'Using your phone’s location to load nearby venues.'}
                </Text>
              </>
            ) : liveDiscoveryState === 'error' || liveDiscoveryState === 'permission-denied' ? (
              <>
                <Ionicons name="cloud-offline-outline" size={28} color={colors.green700} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  Live venues did not load · {liveDiscoveryFailure ?? 'UNKNOWN-STATE'}
                </Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                  {liveDiscoveryFailure === 'CLIENT-RATE-LIMIT'
                    ? 'Panda has paused extra searches to stay within the service limit. Wait a moment, then retry.'
                    : liveDiscoveryFailure === 'API-RATE-LIMIT'
                      ? 'The live venue service asked this request to slow down. Wait a minute, then retry.'
                      : 'Panda is not showing the built-in London catalogue. Tap Retry to request genuinely nearby places again.'}
                </Text>
                <Text style={[styles.emptyDiagnostic, { color: colors.mutedForeground }]}>
                  Diagnostic: {liveDiscoveryFailure ?? 'UNKNOWN-STATE'}
                </Text>
                <Pressable
                  accessibilityLabel="Retry live nearby places"
                  accessibilityRole="button"
                  onPress={() => void loadLiveVenues(true)}
                  style={({ pressed }) => [
                    styles.emptyRetryButton,
                    { backgroundColor: colors.honey },
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={[styles.emptyRetryText, { color: colors.honeyInk }]}>Retry live venues</Text>
                </Pressable>
              </>
            ) : feedPageFailure && category !== 'All' ? (
              <>
                <Ionicons name="cloud-offline-outline" size={28} color={colors.green700} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  This category could not load · {feedPageFailure}
                </Text>
                {feedPageFailure === 'CLIENT-RATE-LIMIT' || feedPageFailure === 'API-RATE-LIMIT' ? (
                  <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}
>
                    {feedPageFailure === 'CLIENT-RATE-LIMIT'
                      ? 'Panda has paused extra searches to stay within the service limit. Wait a moment, then retry.'
                      : 'The live venue service asked this request to slow down. Wait a minute, then retry.'}
                  </Text>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void loadExpandedCategory(category)}
                  style={[styles.emptyRetryButton, { backgroundColor: colors.honey }]}
                >
                  <Text style={[styles.emptyRetryText, { color: colors.honeyInk }]}>Retry category</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Ionicons name="search-outline" size={28} color={colors.green700} />
                <Text style={[styles.emptyTitle, { color: colors.foreground }]}>
                  {feedCursors.current.has(category) ? 'More nearby places are available' : 'No places found'}
                </Text>
                <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
                  {feedCursors.current.has(category)
                    ? 'Continue the nearby search to find more matching venues.'
                    : 'Try a different area or category.'}
                </Text>
                {feedCursors.current.has(category) ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void loadMoreFeed()}
                    style={[styles.emptyRetryButton, { backgroundColor: colors.honey }]}
                  >
                    <Text style={[styles.emptyRetryText, { color: colors.honeyInk }]}>Find more nearby</Text>
                  </Pressable>
                ) : null}
              </>
            )}
          </View>
        }
        ListFooterComponent={
          category === 'Stays' && (staySearchResults !== null || staySearchLoading) ? null : isDiscoveryRequestActive ? (
            <View
              style={styles.feedFooter}
              accessibilityLiveRegion="polite"
              testID={category === 'All' && initialBatchLoading ? 'discovery-initial-batch-loading' : 'discovery-next-page-loading'}
            >
              <ActivityIndicator color={colors.green700} />
              <Text style={[styles.liveStatusText, { color: colors.mutedForeground }]}>
                {displayedVenues.length} places shown · finding more nearby…
              </Text>
            </View>
          ) : feedPageFailure && feedCursors.current.has(category) ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => void loadMoreFeed()}
              style={styles.feedFooter}
            >
              <Text style={[styles.liveRetryText, { color: colors.green700 }]}>
                Couldn’t load the next page ({feedPageFailure}) · tap to retry
              </Text>
            </Pressable>
          ) : displayedVenues.length > 0 && feedCursors.current.has(category) ? (
            <Pressable
              accessibilityLabel="Load more nearby venues"
              accessibilityRole="button"
              onPress={() => void loadMoreFeed()}
              style={styles.feedFooter}
              testID="discovery-load-more"
            >
              <Text style={[styles.liveRetryText, { color: colors.green700 }]}>Show more nearby</Text>
            </Pressable>
          ) : null
        }
      />
      <BangingDrawer
        onOpenChange={handleBangingOpenChange}
        venues={bangingVenues}
        status={bangingStatus}
        isSaved={isSaved}
        onToggleSaved={toggleSaved}
        onPress={(venue) => router.push({
          pathname: '/venue/[id]',
          params: {
            id: venue.id,
            venueData: JSON.stringify(withVenueActivityContext(venue, 'banging')),
            plannerLocation: liveArea,
          },
        })}
      />
      <PandaPlannerSheet
        initialLocation={plannerLocation}
        initialMode={plannerMode}
        initialMorningOption={plannerMorningOption === 'on-the-go' || plannerMorningOption === 'proper-brekkie' ? plannerMorningOption : undefined}
        initialPlanIds={typeof plannerIds === 'string' ? plannerIds : undefined}
        initialPlanVenues={typeof plannerVenues === 'string' ? plannerVenues : undefined}
        initialLockedStops={typeof plannerLockedStops === 'string' ? plannerLockedStops : undefined}
        initialLocationData={typeof plannerLocationData === 'string' ? plannerLocationData : undefined}
        initialPrice={plannerPrice}
        onOpenVenue={(venue, context) =>
          router.push({
            pathname: '/venue/[id]',
            params: {
              id: venue.id,
              venueData: JSON.stringify(venue),
              fromPlanner: '1',
              plannerIds: context.plan.map((item) => item.id).join(','),
              plannerVenues: JSON.stringify(context.plan),
              plannerMode: context.mode,
              plannerPrice: context.price,
              plannerLocation: context.location,
            },
          })
        }
        openRequest={openPlanner ? plannerRequest || openPlanner : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  fixedHeader: {
    flexShrink: 0,
    overflow: 'hidden',
    paddingHorizontal: 18,
    paddingBottom: 2,
    position: 'relative',
  },
  content: {
    paddingHorizontal: 18,
  },
  feed: {
    flex: 1,
  },
  feedContent: {
    paddingHorizontal: 18,
    paddingBottom: FEED_BOTTOM_CLEARANCE,
  },
  suggestionsHeader: {
    zIndex: 10,
  },
  stayProviderRow: { flexDirection: 'row', gap: 8, marginTop: 8, width: '100%' },
  stayProviderCard: { alignItems: 'center', borderRadius: 14, flex: 1, flexDirection: 'row', gap: 7, minHeight: 62, paddingHorizontal: 9, paddingVertical: 8 },
  stayProviderCopy: { flex: 1, minWidth: 0 },
  stayProviderEyebrow: { color: '#F2DFA8', fontFamily: 'Inter_700Bold', fontSize: 8, letterSpacing: 0.8 },
  stayProviderTitle: { color: '#FFFFFF', fontFamily: 'Inter_700Bold', fontSize: 11 },
  stayProviderArea: { color: '#DCE8E1', fontFamily: 'Inter_500Medium', fontSize: 9, marginTop: 1 },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  modePill: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 7,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  modeDot: {
    borderRadius: 999,
    height: 7,
    width: 7,
  },
  modeText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 12,
  },
  search: {
    alignItems: 'center',
    borderRadius: 18,
    elevation: 4,
    flexDirection: 'row',
    gap: 10,
    marginTop: 15,
    paddingHorizontal: 15,
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.1,
    shadowRadius: 14,
  },
  searchInput: {
    flex: 1,
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    minHeight: 50,
    paddingVertical: 0,
  },
  searchSubmit: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
    width: 28,
  },
  categories: {
    alignItems: 'flex-start',
    gap: 8,
    paddingBottom: 17,
    paddingHorizontal: 2,
    paddingTop: 9,
  },
  topCategoriesHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
  },
  categoryItem: {
    alignItems: 'center',
    gap: 5,
    width: 64,
  },
  categoryIcon: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    elevation: 2,
    height: 49,
    justifyContent: 'center',
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    width: 49,
  },
  categoryEmoji: {
    fontSize: 23,
    lineHeight: 29,
  },
  categoryLabel: {
    fontFamily: 'Inter_700Bold',
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    width: '100%',
  },
  sectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 11,
    marginTop: 5,
  },
  staysSearchContent: {
    alignSelf: 'stretch',
    minWidth: 0,
    width: '100%',
  },
  sectionTitleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  sectionAccent: {
    borderRadius: 999,
    height: 21,
    width: 4,
  },
  sectionTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.35,
  },
  sectionSubtitle: {
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
    marginTop: 3,
  },
  countPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  countText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 11,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 6,
  },
  filterPill: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 3,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  filterText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 10,
  },
  liveStatusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 7,
    marginBottom: 9,
    minHeight: 18,
  },
  liveStatusDot: {
    borderRadius: 999,
    height: 7,
    width: 7,
  },
  liveStatusText: {
    flex: 1,
    fontFamily: 'Inter_500Medium',
    fontSize: 11,
  },
  liveRetryText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 11,
  },
  feedFooter: {
    alignItems: 'center',
    gap: 8,
    justifyContent: 'center',
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  listItem: {
    marginBottom: 0,
    width: '100%',
  },
  listItemLeft: {
    paddingRight: 0,
  },
  listItemRight: {
    paddingLeft: 0,
  },
  empty: {
    alignItems: 'center',
    borderRadius: 22,
    justifyContent: 'center',
    minHeight: 180,
    padding: 24,
  },
  emptyTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 17,
    marginTop: 9,
  },
  emptyBody: {
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    marginTop: 6,
    textAlign: 'center',
  },
  emptyDiagnostic: {
    fontFamily: 'Inter_500Medium',
    fontSize: 11,
    marginTop: 8,
    textAlign: 'center',
  },
  emptyRetryButton: {
    borderRadius: 999,
    marginTop: 16,
    paddingHorizontal: 18,
    paddingVertical: 11,
  },
  emptyRetryText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 13,
  },
  aiFab: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 2,
    bottom: 92,
    elevation: 7,
    height: 58,
    justifyContent: 'center',
    position: 'absolute',
    right: 18,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    width: 58,
  },
  aiFabLabel: {
    borderRadius: 999,
    bottom: -7,
    paddingHorizontal: 7,
    paddingVertical: 3,
    position: 'absolute',
    right: -8,
  },
  aiFabLabelText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 9,
  },
  pressed: {
    opacity: 0.72,
    transform: [{ scale: 0.98 }],
  },
});

function BambooBackdrop({ colors }: { colors: ReturnType<typeof useColors> }) {
  return (
    <Svg
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      viewBox="0 0 402 290"
    >
      <Path
        d="M-34 190 C 36 153, 16 93, 76 45 C 110 18, 136 9, 169 -7"
        fill="none"
        opacity={0.16}
        stroke={colors.mint300}
        strokeLinecap="round"
        strokeWidth={15}
      />
      <Path
        d="M-18 264 C 52 222, 62 174, 98 126 C 122 93, 154 73, 191 50"
        fill="none"
        opacity={0.12}
        stroke={colors.mint300}
        strokeLinecap="round"
        strokeWidth={10}
      />
      <Path
        d="M302 4 C 340 30, 364 71, 386 128 C 398 160, 414 186, 440 208"
        fill="none"
        opacity={0.11}
        stroke={colors.secondary}
        strokeLinecap="round"
        strokeWidth={14}
      />
      <Path
        d="M62 75 C 25 40, 24 7, 36 -20 C 71 -11, 91 18, 62 75Z"
        fill={colors.mint100}
        opacity={0.5}
      />
      <Path
        d="M116 118 C 82 91, 80 61, 92 33 C 122 42, 140 68, 116 118Z"
        fill={colors.secondary}
        opacity={0.6}
      />
      <Path
        d="M324 82 C 350 43, 379 35, 407 42 C 397 74, 370 94, 324 82Z"
        fill={colors.mint100}
        opacity={0.64}
      />
      <Path
        d="M294 192 C 322 150, 352 141, 385 151 C 374 185, 345 204, 294 192Z"
        fill={colors.secondary}
        opacity={0.56}
      />
    </Svg>
  );
}
