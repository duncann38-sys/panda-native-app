import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useRef, useState, useEffect } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  Animated,
  PanResponder,
} from 'react-native';
import type { DimensionValue, StyleProp, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PandaIcon, type PandaIconName } from '@/components/PandaIcon';
import { VenueWeatherCard } from '@/components/VenueWeatherCard';
import { VenuePhoto, venuePhotosFor, type VenuePhotoItem } from '@/components/VenuePhoto';
import { PANDA_RUNTIME_API } from '@/constants/services';
import { NonHospitalityActions } from '@/components/NonHospitalityActions';
import { isNonHospitalityVenue } from '@/utils/non-hospitality-actions';
import { useLiveVenues } from '@/context/live-venues';
import { getVenue, type Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import { useVenueCardDesign } from '@/hooks/useVenueCardDesign';
import { recordVenueActivity } from '@/utils/record-venue-activity';
import { shouldLoadGalleryPhoto } from '@/utils/gallery-photo-loading';
import { fullCardOpenStatus, hydrateVenueDetails } from '@/utils/venue-detail-hydration';
import { isGooglePlaceVenue } from '@/utils/google-place-eligibility';

type GoogleVenueProfile = {
  id: string;
  price?: string;
  todayHours?: string | null;
  phone?: string | null;
  photoNames?: Array<{ name: string; attribution: string }>;
  rating: number | null;
  ratingCount: number | null;
  openNow: boolean | null;
  address: string;
  primaryType: string;
  editorialSummary: string | null;
  highlights: Array<{
    id: string;
    label: string;
  }>;
  latitude: number | null;
  longitude: number | null;
  website: string | null;
  googleMapsUrl: string;
  source: 'google_places';
};

type TransitStation = {
  id?: string;
  name: string;
  address?: string;
  latitude: number;
  longitude: number;
  googleMapsUrl?: string;
  source: 'google_places' | 'google_routes';
};

type TransitWalk = {
  distanceMeters: number;
  durationMinutes: number;
  polyline?: string;
  source: 'google_routes';
};

type TransitStep = {
  mode: 'WALK' | 'TRANSIT';
  vehicleType?: string;
  instruction: string;
  durationMinutes: number;
  distanceMeters: number;
  lineName: string | null;
  headsign: string | null;
  departureStop: string | null;
  arrivalStop: string | null;
  departureTime?: string;
  arrivalTime?: string;
  liveDepartureTime?: string;
  liveUpdatedAt?: string;
  departurePlatform?: string;
  polyline?: string;
};

type TransitContext = {
  recommendation?: 'walk' | 'transit';
  recommendationReason?: string;
  directWalk?: TransitWalk | null;
  originStation: TransitStation;
  destinationStation: TransitStation;
  originWalk: TransitWalk | null;
  transitRoute: {
    durationMinutes: number;
    distanceMeters: number;
    steps: TransitStep[];
    updatedAt?: string;
    polyline?: string;
    timingSource?: 'google_estimate' | 'tfl_live' | 'unavailable';
    source: 'google_routes';
  } | null;
  venueWalk: {
    distanceMeters: number;
    durationMinutes: number;
    polyline?: string;
    source: 'google_routes';
  } | null;
  source: 'google_places';
  updatedAt?: string;
  timingSource?: 'google_estimate' | 'tfl_live' | 'unavailable';
};

type TransitStatus = 'idle' | 'loading' | 'ready' | 'permission-denied' | 'unavailable';

const GOOGLE_HIGHLIGHT_ICONS: Record<string, PandaIconName> = {
  'live-music': 'smile',
  'outdoor-seating': 'globe',
  cocktails: 'globe',
  beer: 'globe',
  wine: 'globe',
  reservations: 'calendar',
  groups: 'smile',
  children: 'smile',
  dogs: 'smile',
  vegetarian: 'award',
  breakfast: 'award',
  brunch: 'award',
  coffee: 'globe',
  delivery: 'navigate',
  takeaway: 'navigate',
  'dine-in': 'award',
};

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

export default function VenueDetailScreen() {
  const colors = useColors('light');
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    id,
    fromPlanner,
    plannerIds,
    plannerVenues: plannerVenueData,
    plannerMode,
    plannerLocation,
    plannerPrice,
    venueData,
  } = useLocalSearchParams<{
    id: string;
    fromPlanner?: string;
    plannerIds?: string;
    plannerVenues?: string;
    plannerMode?: string;
    plannerLocation?: string;
    plannerPrice?: string;
    venueData?: string;
  }>();
  const { coordinates, refreshLocation } = useLiveVenues();
  const dynamicVenue = useMemo(() => {
    if (!venueData) return null;
    try {
      const parsed = JSON.parse(String(venueData)) as Venue;
      return parsed?.id === id ? parsed : null;
    } catch {
      return null;
    }
  }, [id, venueData]);
  const dynamicPlannerVenues = useMemo(
    () => parsePlannerVenueData(String(plannerVenueData || '')),
    [plannerVenueData],
  );
  const listingVenue = dynamicVenue ?? dynamicPlannerVenues.find((item) => item.id === id) ?? getVenue(id ?? '');
  const [profileResult, setGoogleProfile] = useState<GoogleVenueProfile | null>(null);
  const [profilePending, setProfilePending] = useState(false);
  const googleProfile = profileResult?.id === listingVenue?.id ? profileResult : null;
  const googleHighlights = Array.isArray(googleProfile?.highlights) ? googleProfile.highlights : [];
  const venue = useMemo(() => hydrateVenueDetails(listingVenue, googleProfile), [listingVenue, googleProfile]);
  const plannerOpen = fromPlanner === '1' && Boolean(plannerIds);
  const openedVenueId = useRef<string | null>(null);
  useEffect(() => {
    if (venue && openedVenueId.current !== venue.id) {
      openedVenueId.current = venue.id;
      recordVenueActivity('detail_open', venue);
    }
  }, [venue]);
  
  const photos = venue ? venuePhotosFor(venue, true, 1200) : [];

  const [heroActive, setHeroActive] = useState(0);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryActive, setGalleryActive] = useState(0);
  const [transitContext, setTransitContext] = useState<TransitContext | null>(null);
  const [transitStatus, setTransitStatus] = useState<TransitStatus>('idle');
  const [transitRetryKey, setTransitRetryKey] = useState(0);
  const [scrollViewportHeight, setScrollViewportHeight] = useState(0);
  const [scrollContentHeight, setScrollContentHeight] = useState(0);
  const detailScrollRef = useRef<ScrollView>(null);
  const { width, height } = useWindowDimensions();
  const screenBottomInset =
    Platform.OS === 'web' ? 0 : Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 0);
  const { cardColors, fonts } = useVenueCardDesign('light');
  const venueSurface = cardColors.surface;
  const detailsCanScroll =
    scrollViewportHeight > 0 && scrollContentHeight > scrollViewportHeight + 2;

  useEffect(() => {
    if (scrollViewportHeight > 0 && scrollContentHeight > 0 && !detailsCanScroll) {
      detailScrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [detailsCanScroll, scrollContentHeight, scrollViewportHeight]);

  useEffect(() => {
    const placeId = venue?.id;
    if (!placeId || !isGooglePlaceVenue(venue)) {
      setGoogleProfile(null);
      return;
    }

    const controller = new AbortController();
    setGoogleProfile(null);
    setProfilePending(true);
    fetch(`${PANDA_RUNTIME_API}/api/partner/venues/${encodeURIComponent(placeId)}/profile`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Google venue profile unavailable');
        return response.json() as Promise<GoogleVenueProfile>;
      })
      .then((profile) => {
        const safeProfile = profile && typeof profile === 'object' ? profile : null;
        setGoogleProfile(safeProfile
          ? {
              ...safeProfile,
              highlights: Array.isArray(safeProfile.highlights) ? safeProfile.highlights : [],
            }
          : null);
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === 'AbortError') return;
        setGoogleProfile(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setProfilePending(false);
      });

    return () => controller.abort();
  }, [venue?.id, venue?.source]);

  useEffect(() => {
    const placeId = venue?.id;
    if (!placeId || !isGooglePlaceVenue(venue)) {
      setTransitContext(null);
      setTransitStatus('unavailable');
      return;
    }

    let active = true;
    const controller = new AbortController();
    setTransitContext(null);
    setTransitStatus('loading');

    void (async () => {
      try {
        const location = coordinates
          ? { status: 'ready' as const, coordinates }
          : await refreshLocation(true);
        if (!active) return;
        if (location.status === 'permission-denied') {
          setTransitStatus('permission-denied');
          return;
        }
        if (location.status !== 'ready') throw new Error('Current location unavailable');
        if (!active) return;
        const response = await fetch(
          `${PANDA_RUNTIME_API}/api/partner/venues/${encodeURIComponent(placeId)}/transit?latitude=${encodeURIComponent(location.coordinates.latitude)}&longitude=${encodeURIComponent(location.coordinates.longitude)}`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error('Live transit information unavailable');
        const context = (await response.json()) as TransitContext;
        if (!active) return;
        setTransitContext(context);
        setTransitStatus('ready');
      } catch (error) {
        if (!active || (error instanceof Error && error.name === 'AbortError')) return;
        setTransitContext(null);
        setTransitStatus('unavailable');
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [coordinates, refreshLocation, transitRetryKey, venue?.id, venue?.source]);

  if (!venue) {
    return (
      <View style={[styles.notFound, { backgroundColor: colors.background }]}>
        <Text style={[styles.notFoundTitle, { color: colors.foreground }]}>Venue unavailable</Text>
        <Pressable onPress={() => router.back()} style={[styles.primaryAction, { backgroundColor: colors.green800 }]}>
          <Text style={[styles.primaryActionText, { color: colors.primaryForeground }]}>Close</Text>
        </Pressable>
      </View>
    );
  }

  const displayedRating =
    googleProfile?.rating != null ? googleProfile.rating.toFixed(1) : String(venue.rating ?? '');
  const displayedRatingCount = googleProfile?.ratingCount ?? venue.ratingCount;
  const ratingCountLabel = displayedRatingCount > 0
    ? `${displayedRating} (${displayedRatingCount.toLocaleString()})`
    : displayedRating;
  const displayedType = googleProfile?.primaryType || venue.type;
  const displayedPrice = googleProfile?.price?.trim() || venue.price?.trim() || '';
  const displayedDescription = venue.description?.trim() || googleProfile?.editorialSummary?.trim() || '';
  const displayedOpenNow = fullCardOpenStatus(venue, googleProfile);
  const venueAddress = (venue as Venue & { address?: unknown }).address;
  const displayedAddress =
    [
      googleProfile?.address,
      venue.fullAddress,
      venueAddress,
      venue.neighborhood,
    ].find((candidate): candidate is string => typeof candidate === 'string' && candidate.trim().length > 0)?.trim()
      || 'Address unavailable';
  const paidPremium = Boolean(venue.premium && venue.banging);
  const travelDistanceLabel = [venue.distance, venue.walkingTime]
    .filter((part) => typeof part === 'string' && part.trim().length > 0)
    .join(' · ');
  const hasDisplayedRating = Boolean(displayedRating.trim());

  const retryTransit = () => setTransitRetryKey((current) => current + 1);
  const openWalkingDirections = () => {
    recordVenueActivity('directions_click', venue);
    if (venue.source === 'openstreetmap'
      && typeof venue.latitude === 'number' && Number.isFinite(venue.latitude)
      && typeof venue.longitude === 'number' && Number.isFinite(venue.longitude)) {
      const destination = `${venue.latitude},${venue.longitude}`;
      void Linking.openURL(
        `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=walking`,
      ).catch(() => Alert.alert('Directions unavailable', 'Could not open walking directions for this venue.'));
      return;
    }
    router.push({
      pathname: '/map',
      params: {
        directionsVenueId: venue.id,
        directionsVenueData: JSON.stringify({
          ...venue,
          latitude: googleProfile?.latitude ?? venue.latitude,
          longitude: googleProfile?.longitude ?? venue.longitude,
        }),
        directionsReturn: 'back',
        plannerLocation: venue.neighborhood || 'Current location',
      },
    });
  };
  const officialVenueUrl = googleProfile?.website || venue.website;
  const openVenuePage = (kind: 'menu' | 'reservation') => {
    router.push({
      pathname: kind === 'menu' ? '/venue/[id]/menu' : '/venue/[id]/reservation',
      params: {
        id: venue.id,
        venueData: JSON.stringify(venue),
        pageUrl: kind === 'menu' ? officialVenueUrl : '',
      },
    });
  };
  const openTransitRoute = () => {
    if (!transitContext) return;
    if (transitContext.recommendation === 'walk') {
      openWalkingDirections();
      return;
    }
    const originStation = transitContext.originStation;
    const destinationStation = transitContext.destinationStation;
    if (
      !originStation?.name
      || !destinationStation?.name
      || !Number.isFinite(originStation.latitude)
      || !Number.isFinite(originStation.longitude)
      || !Number.isFinite(destinationStation.latitude)
      || !Number.isFinite(destinationStation.longitude)
      || originStation.latitude < -90
      || originStation.latitude > 90
      || destinationStation.latitude < -90
      || destinationStation.latitude > 90
      || originStation.longitude < -180
      || originStation.longitude > 180
      || destinationStation.longitude < -180
      || destinationStation.longitude > 180
    ) {
      retryTransit();
      return;
    }
    const numericParam = (value: unknown) =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0 ? String(value) : '';
    recordVenueActivity('directions_click', venue);
    router.push({
      pathname: '/map',
      params: {
        directionsVenueId: venue.id,
        transitOriginName: originStation.name,
        transitDestinationName: destinationStation.name,
        transitOriginCoordinates: originStation.latitude + ',' + originStation.longitude,
        transitDestinationCoordinates: destinationStation.latitude + ',' + destinationStation.longitude,
        transitOriginPolyline: transitContext.originWalk?.polyline ?? '',
        transitPolyline: transitContext.transitRoute?.polyline ?? '',
        transitDestinationPolyline: transitContext.venueWalk?.polyline ?? '',
        transitOriginWalkMinutes: numericParam(transitContext.originWalk?.durationMinutes),
        transitOriginWalkDistance: numericParam(transitContext.originWalk?.distanceMeters),
        transitDurationMinutes: numericParam(transitContext.transitRoute?.durationMinutes),
        transitDistanceMeters: numericParam(transitContext.transitRoute?.distanceMeters),
        transitSteps: Array.isArray(transitContext.transitRoute?.steps) && transitContext.transitRoute.steps.length
          ? JSON.stringify(transitContext.transitRoute.steps)
          : '',
        transitWalkMinutes: numericParam(transitContext.venueWalk?.durationMinutes),
        transitWalkDistance: numericParam(transitContext.venueWalk?.distanceMeters),
        transitUpdatedAt: transitContext.transitRoute?.updatedAt ?? transitContext.updatedAt ?? '',
        directionsVenueData: JSON.stringify({
          ...venue,
          latitude: googleProfile?.latitude ?? venue.latitude,
          longitude: googleProfile?.longitude ?? venue.longitude,
        }),
        plannerIds: plannerOpen ? plannerIds || '' : '',
        plannerVenues: plannerOpen ? String(plannerVenueData || '') : '',
        plannerLocation: plannerOpen ? plannerLocation || 'Current location' : venue.neighborhood,
        ...(plannerOpen
          ? {
              plannerMode: plannerMode || 'night',
              plannerPrice: plannerPrice || '££',
            }
          : {}),
      },
    });
  };

  const openGallery = () => {
    recordVenueActivity('photo_click', venue);
    setGalleryActive(heroActive);
    setGalleryOpen(true);
  };

  const closeGallery = () => {
    setHeroActive(galleryActive);
    setGalleryOpen(false);
  };

  const closeVenue = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace('/');
  };

  // Keep the hero editorial but compact enough that the venue essentials and
  // primary actions can share the first mobile frame.
  const heroHeight = Math.min(400, Math.max(278, height * 0.33));

  const backToPlanner = () => {
    const plannerHref = {
      pathname: '/' as const,
      params: {
        openPlanner: plannerMode || 'night',
        plannerIds: plannerIds || '',
        plannerVenues: String(plannerVenueData || ''),
        plannerLocation: plannerLocation || 'Current location',
        plannerPrice: plannerPrice || '££',
      },
    };
    if (router.canDismiss()) {
      router.dismissTo(plannerHref);
      return;
    }
    router.replace(plannerHref);
  };

  if (plannerOpen) {
    const plannerBackgroundVenues = dynamicPlannerVenues.length
      ? dynamicPlannerVenues
      : String(plannerIds || '')
        .split(',')
        .map((plannerId) => getVenue(plannerId))
        .filter((plannerVenue): plannerVenue is Venue => Boolean(plannerVenue));

    return (
      <PlannerVenuePreview
        colors={colors}
        insets={insets}
        onBack={backToPlanner}
        onDirections={openWalkingDirections}
        onMenu={() => openVenuePage('menu')}
        onReservation={() => openVenuePage('reservation')}
        plannerMode={plannerMode || 'night'}
        plannerVenues={plannerBackgroundVenues}
        photos={photos}
        venue={venue}
        width={width}
        displayedAddress={displayedAddress}
        displayedOpenNow={displayedOpenNow}
        displayedRating={displayedRating}
        displayedRatingCount={displayedRatingCount}
        displayedType={displayedType}
        transitContext={transitContext}
        onOpenTransitRoute={openTransitRoute}
        onRetryTransit={retryTransit}
        transitStatus={transitStatus}
      />
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.ivory, paddingBottom: screenBottomInset }]}>
      {/* Fixed hero area: only the venue information panel below it scrolls. */}
      <View style={{ height: heroHeight, backgroundColor: colors.ivory }}>
        {photos.length > 0 ? (
          <>
            <UniversalSwiper
              photos={photos}
              activeIndex={heroActive}
              width={width}
              height={heroHeight}
              onIndexChange={setHeroActive}
              onPhotoTap={openGallery}
            />
            <LinearGradient
              pointerEvents="none"
              colors={['transparent', cardColors.photoShade]}
              locations={[0.35, 1]}
              style={StyleSheet.absoluteFillObject}
            />
            <View pointerEvents="none" style={[styles.heroOverlay, styles.editorialHeroOverlay]}>
              <View style={styles.heroCaptionBlock}>
                {photos[heroActive]?.attribution ? (
                  <View style={[styles.heroCredit, { backgroundColor: cardColors.photoCreditBackground }]}>
                    <Text numberOfLines={2} style={[styles.heroCreditText, { fontFamily: fonts.medium, color: cardColors.photoCreditForeground }]}>
                      {photos[heroActive].attribution}
                    </Text>
                  </View>
                ) : null}
                <Text numberOfLines={1} style={[styles.heroCaption, { fontFamily: fonts.display, color: cardColors.onGreen }]}>
                  {venue.neighborhood || displayedType}
                </Text>
              </View>
              {photos.length > 1 && (
                <View style={styles.pagination}>
                  {photos.map((_, idx) => (
                    <View
                      key={idx}
                      style={[
                        styles.dot,
                        {
                          backgroundColor: idx === heroActive ? '#FFF' : 'rgba(255,255,255,0.4)',
                          width: idx === heroActive ? 18 : 6,
                        },
                      ]}
                    />
                  ))}
                </View>
              )}
            </View>
          </>
        ) : (
          <View style={[styles.heroFallback, { backgroundColor: colors.ivory, width, height: heroHeight }]}>
            <Text style={[styles.heroFallbackText, { color: colors.mutedForeground }]}>
              {venue.name.charAt(0)}
            </Text>
          </View>
        )}
      </View>

      <View
        style={[
          styles.detailsPanel,
          {
            backgroundColor: venueSurface,
          },
          paidPremium && { borderWidth: 1, borderColor: cardColors.gold },
        ]}
      >
        {/* This header stays pinned while the detail content scrolls behind it. */}
        <View
          style={[
            styles.pinnedHeader,
            {
              backgroundColor: venueSurface,
              shadowColor: cardColors.ink,
              borderBottomColor: cardColors.rule,
            },
          ]}
        >
          <View style={styles.gripContainer}>
            <View style={[styles.grip, { backgroundColor: cardColors.border }]} />
          </View>

          {paidPremium ? (
            <View pointerEvents="none" style={[styles.paidPremiumRule, { backgroundColor: colors.gold }]} />
          ) : null}
          {(venue.premium || venue.promoted) && (
            <View
              style={[
                styles.premiumLabel,
                styles.editorialPremium,
                {
                  backgroundColor: venue.premium ? colors.goldSoft : colors.honeySoft,
                  borderColor: venue.premium ? colors.goldLine : colors.honey,
                  shadowColor: colors.goldDeep,
                },
                paidPremium ? [styles.paidPremiumLabel, { backgroundColor: colors.green900, borderColor: colors.gold }] : null,
              ]}
            >
              <PandaIcon name="award" size={13} color={paidPremium ? colors.honey : colors.goldDeep} />
              <Text style={[styles.premiumLabelText, { color: paidPremium ? colors.goldLine : colors.honeyInk }]}>
                {paidPremium ? 'Premium' : 'Promoted'}
              </Text>
            </View>
          )}

          <View style={styles.venueTitleRow}>
            <View style={styles.editorialHeading}>
              <Text numberOfLines={1} style={[styles.editorialKicker, { fontFamily: fonts.bold, color: cardColors.muted }]}>
                THE LOCAL EDIT{venue.neighborhood ? ` · ${venue.neighborhood.toUpperCase()}` : ''}
              </Text>
              <Text style={[styles.title, styles.venueTitle, styles.editorialTitle, { color: cardColors.ink, fontFamily: fonts.bold }]}>{venue.name}</Text>
              {paidPremium ? <View style={[styles.paidPremiumUnderline, { backgroundColor: colors.gold }]} /> : null}
            </View>
            {!isNonHospitalityVenue(venue) && displayedPrice ? (
              <View style={[styles.editorialPrice, { backgroundColor: cardColors.soft }]}>
                <Text style={[styles.editorialPriceText, { color: cardColors.ink, fontFamily: fonts.bold }]}>{displayedPrice}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.chips}>
            {hasDisplayedRating ? (
              <MetaChip
                refined
                fontFamily={fonts.medium}
                icon="star"
                label={ratingCountLabel}
                background={cardColors.goldSoft}
                foreground={cardColors.goldInk}
              />
            ) : null}
            <MetaChip refined fontFamily={fonts.medium} label={displayedType} background={cardColors.soft} foreground={cardColors.ink} />
            {venue.source !== 'openstreetmap' ? (
              <MetaChip
                refined
                fontFamily={fonts.medium}
                icon="clock"
                label={displayedOpenNow === null ? (profilePending ? 'Checking hours' : 'Hours unavailable') : displayedOpenNow ? 'Open now' : 'Closed'}
                background={displayedOpenNow === null ? colors.muted : displayedOpenNow ? colors.openBackground : colors.closedBackground}
                foreground={displayedOpenNow === null ? colors.mutedForeground : displayedOpenNow ? colors.openForeground : colors.closedForeground}
              />
            ) : null}
            {travelDistanceLabel ? (
              <MetaChip
                refined
                fontFamily={fonts.medium}
                icon="map"
                label={travelDistanceLabel}
                background={colors.muted}
                foreground={colors.green800}
              />
            ) : null}
          </View>
        </View>

        <ScrollView
          ref={detailScrollRef}
          contentContainerStyle={{ backgroundColor: venueSurface }}
          showsVerticalScrollIndicator={false}
          bounces={false}
          alwaysBounceVertical={false}
          directionalLockEnabled
          overScrollMode="never"
          scrollEnabled={detailsCanScroll}
          onLayout={(event) => setScrollViewportHeight(event.nativeEvent.layout.height)}
          onContentSizeChange={(_, contentHeight) => setScrollContentHeight(contentHeight)}
          style={styles.detailsScroll}
        >
          <View
            style={[
              styles.detailsContent,
              {
                backgroundColor: venueSurface,
              },
            ]}
          >
            <View
              style={[
                styles.contextPanel,
                styles.editorialContext,
                {
                  backgroundColor: cardColors.soft,
                  borderColor: cardColors.border,
                },
              ]}
            >
              {displayedDescription ? (
                <Text style={[styles.description, styles.editorialDescription, { color: cardColors.muted, fontFamily: fonts.medium }]}>{displayedDescription}</Text>
              ) : null}

              <View style={styles.addressRow}>
                <View style={[styles.addressIcon, styles.editorialAddressIcon, { backgroundColor: cardColors.soft }]}>
                  <PandaIcon name="map-pin" size={17} color={cardColors.greenAction} />
                </View>
                <View style={styles.addressTextContainer}>
                  <Text style={[styles.address, styles.editorialAddress, { color: cardColors.ink, fontFamily: fonts.bold }]}>{displayedAddress}</Text>
                </View>
              </View>
            </View>

            {hasDisplayedRating ? (
              <View style={[styles.pandaRatingCard, { backgroundColor: cardColors.goldSoft, borderColor: cardColors.gold }]}>
                <View style={styles.pandaRatingCopy}>
                  <Text style={[styles.pandaRatingTitle, { color: cardColors.ink, fontFamily: fonts.bold }]}>Panda Rating</Text>
                  <Text style={[styles.pandaRatingCaption, { color: cardColors.muted, fontFamily: fonts.medium }]}>Curated by Panda</Text>
                </View>
                <PandaRatingBadge colors={colors} rating={displayedRating} />
              </View>
            ) : null}

            {isNonHospitalityVenue(venue) ? <NonHospitalityActions venue={venue} /> : <View style={styles.editorialActions}>
              <ActionButton
                refined
                fontFamily={fonts.bold}
                label="View menu"
                icon="globe"
                background={cardColors.primaryAction}
                foreground={cardColors.goldInk}
                onPress={() => openVenuePage('menu')}
              />
              <ActionButton
                refined
                fontFamily={fonts.bold}
                label="Reserve"
                icon="calendar"
                background={cardColors.greenAction}
                foreground={cardColors.onGreen}
                onPress={() => openVenuePage('reservation')}
              />
              <ActionButton
                refined
                fontFamily={fonts.bold}
                label="Directions"
                icon="navigate"
                background={cardColors.greenAction}
                foreground={cardColors.onGreen}
                onPress={openWalkingDirections}
              />
              {venue.phone ? (
                <ActionButton
                  refined
                  fontFamily={fonts.bold}
                  label="Call"
                  icon="phone"
                  background={cardColors.soft}
                  foreground={cardColors.ink}
                  onPress={() => {
                    recordVenueActivity('call_click', venue);
                    openExternal(`tel:${venue.phone.replace(/\s/g, '')}`);
                  }}
                />
              ) : null}
            </View>}

            {isGooglePlaceVenue(venue) ? (
              <VenueWeatherCard
                placeId={venue.id}
              />
            ) : null}

            <ConciergeTransitCard
              colors={colors}
              context={transitContext}
              onOpenRoute={openTransitRoute}
              onRetry={retryTransit}
              status={transitStatus}
            />

            <View style={styles.conciergeStack}>
              {googleHighlights.length ? (
                <View style={styles.vibeSection}>
                  <View style={styles.vibeSectionHeading}>
                    <Text style={[styles.vibeSectionTitle, { color: colors.green800 }]}>Google venue details</Text>
                    <Text style={[styles.vibeSectionSource, { color: colors.mutedForeground }]}>Verified source</Text>
                  </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.vibeRow}
                >
                  {googleHighlights.map((highlight) => (
                      <View
                        key={highlight.id}
                        accessibilityLabel={`${highlight.label}, provided by Google Places`}
                        style={[
                          styles.vibeChip,
                          {
                            backgroundColor: colors.card,
                            borderColor: colors.border,
                          },
                        ]}
                      >
                        <PandaIcon
                          name={GOOGLE_HIGHLIGHT_ICONS[highlight.id] ?? 'award'}
                          size={13}
                          color={colors.green800}
                        />
                        <Text style={[styles.vibeChipText, { color: colors.green800 }]}>
                          {highlight.label}
                        </Text>
                      </View>
                    ))}
                </ScrollView>
                </View>
              ) : null}
            </View>

          </View>
        </ScrollView>
      </View>

      {/* Fixed close control stays available while the details panel scrolls. */}
      <BoutiqueCloseButton
        accessibilityLabel="Close venue details"
        onPress={closeVenue}
        colors={colors}
        testID="venue-close"
        round
        containerStyle={[styles.floatingClose, { top: Math.max(16, insets.top + 8) }]}
      />

      {/* Full Screen Gallery */}
      <PhotoGallery
        venue={venue}
        photos={photos}
        visible={galleryOpen}
        active={galleryActive}
        width={width}
        insets={insets}
        onActiveChange={setGalleryActive}
        onClose={closeGallery}
      />
    </View>
  );
}

function PlannerVenuePreview({
  colors,
  displayedAddress,
  displayedOpenNow,
  displayedRating,
  displayedRatingCount,
  displayedType,
  transitContext,
  onOpenTransitRoute,
  onRetryTransit,
  transitStatus,
  insets,
  onBack,
  onDirections,
  onMenu,
  onReservation,
  plannerMode,
  plannerVenues,
  photos,
  venue,
  width,
}: {
  colors: ReturnType<typeof useColors>;
  displayedAddress: string;
  displayedOpenNow: boolean | null;
  displayedRating: string;
  displayedRatingCount: number;
  displayedType: string;
  transitContext: TransitContext | null;
  onOpenTransitRoute: () => void;
  onRetryTransit: () => void;
  transitStatus: TransitStatus;
  insets: ReturnType<typeof useSafeAreaInsets>;
  onBack: () => void;
  onDirections: () => void;
  onMenu: () => void;
  onReservation: () => void;
  plannerMode: string;
  plannerVenues: Venue[];
  photos: VenuePhotoItem[];
  venue: Venue;
  width: number;
}) {
  const [photoIndex, setPhotoIndex] = useState(0);
  const previewWidth = Math.max(280, width * 0.94);

  return (
    <View style={[styles.plannerPreviewScreen, { backgroundColor: colors.mint100 }]}>
      <View style={styles.plannerBackdrop}>
        <View pointerEvents="none" style={styles.plannerBackdropContent}>
          <View style={styles.plannerBackdropHeader}>
            <View>
              <Text style={[styles.plannerBackdropTitle, { color: colors.foreground }]}>Plan my {plannerMode}</Text>
              <Text style={[styles.plannerBackdropSubtitle, { color: colors.mutedForeground }]}>
                Tap a stop · re-roll with Panda Shuffle
              </Text>
            </View>
            <View style={[styles.plannerBackdropClose, { backgroundColor: colors.card }]}>
              <PandaIcon name="x" size={16} color={colors.mutedForeground} />
            </View>
          </View>
          <View style={[styles.plannerBackdropModes, { backgroundColor: colors.card }]}>
            <Text style={[styles.plannerBackdropMode, { color: colors.mutedForeground }]}>🌅 Morning</Text>
            <Text style={[styles.plannerBackdropMode, { color: colors.mutedForeground }]}>🍽️ Lunch</Text>
            <Text style={[styles.plannerBackdropModeActive, { backgroundColor: colors.green800 }]}>
              {plannerMode === 'morning' ? '🌅 Morning' : plannerMode === 'lunch' ? '🍽️ Lunch' : '🌙 Night'}
            </Text>
          </View>
          {plannerVenues.map((plannerVenue, index) => (
            <View key={`${plannerVenue.id}-${index}`} style={[styles.plannerBackdropStop, { backgroundColor: colors.card }]}>
              <View style={styles.plannerBackdropPhoto}>
                <VenuePhoto venue={plannerVenue} venueId={plannerVenue.id} venueName={plannerVenue.name} height={73} />
              </View>
              <View style={styles.plannerBackdropStopCopy}>
                <Text style={[styles.plannerBackdropStopLabel, { color: colors.green700 }]}>
                  {index + 1}. {index === 0 ? 'Dinner' : index === 1 ? 'Drinks' : 'Late night'}
                </Text>
                <Text numberOfLines={1} style={[styles.plannerBackdropStopName, { color: colors.foreground }]}>
                  {plannerVenue.name}
                </Text>
                <Text style={[styles.plannerBackdropStopMeta, { color: colors.mutedForeground }]}>
                  {plannerVenue.rating} · {plannerVenue.walkingTime}
                </Text>
              </View>
            </View>
          ))}
        </View>
        <View pointerEvents="none" style={styles.plannerBackdropVeil} />
      </View>

      <View
        style={[
          styles.plannerPreviewCard,
          {
            backgroundColor: '#FFFBF1',
            borderColor: colors.goldLine,
            marginBottom: Math.max(16, insets.bottom + 10),
            marginTop: Math.max(18, insets.top + 12),
          },
        ]}
      >
        <View style={styles.plannerPreviewHero}>
          {photos.length > 0 ? (
            <UniversalSwiper
              activeIndex={photoIndex}
              height={245}
              onIndexChange={setPhotoIndex}
              photos={photos}
              width={previewWidth}
            />
          ) : (
            <VenuePhoto venue={venue} venueId={venue.id} venueName={venue.name} height={245} />
          )}
          <LinearGradient
            colors={['rgba(5,26,20,0.02)', 'rgba(5,26,20,0.62)']}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          />
          <View pointerEvents="none" style={styles.plannerHeroCopy}>
            <Text style={styles.plannerHeroEyebrow}>FROM YOUR PANDA PLAN</Text>
            <Text numberOfLines={2} style={styles.plannerHeroTitle}>
              {venue.name}
            </Text>
          </View>
          {photos.length > 1 ? (
            <View pointerEvents="none" style={styles.plannerPreviewPagination}>
              {photos.map((photo, index) => (
                <View
                  key={`${photo.uri}-${index}`}
                  style={[
                    styles.plannerPreviewDot,
                    { backgroundColor: index === photoIndex ? '#FFFFFF' : 'rgba(255,255,255,0.48)' },
                    index === photoIndex && styles.plannerPreviewDotActive,
                  ]}
                />
              ))}
            </View>
          ) : null}
        </View>

        <ScrollView
          contentContainerStyle={styles.plannerPreviewContent}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={styles.plannerPreviewChips}>
            {venue.source !== 'openstreetmap' && Boolean(displayedRating.trim()) ? (
              <MetaChip
                icon="star"
                label={`${displayedRating} (${displayedRatingCount})`}
                background={colors.goldSoft}
                foreground={colors.honeyInk}
              />
            ) : null}
            {venue.source !== 'openstreetmap' && !isNonHospitalityVenue(venue) ? (
              <MetaChip
                label={venue.price || '££'}
                background={colors.muted}
                foreground={colors.green800}
              />
            ) : null}
            {venue.source !== 'openstreetmap' ? (
              <MetaChip
                icon="clock"
                label={displayedOpenNow === null ? 'Hours unavailable' : displayedOpenNow ? 'Open now' : 'Closed'}
                background={displayedOpenNow === null ? colors.muted : displayedOpenNow ? colors.openBackground : colors.closedBackground}
                foreground={displayedOpenNow === null ? colors.mutedForeground : displayedOpenNow ? colors.openForeground : colors.closedForeground}
              />
            ) : null}
          </View>

          <Text style={[styles.plannerPreviewType, { color: colors.green700 }]}>{displayedType}</Text>
          <Text style={[styles.plannerPreviewDescription, { color: colors.mutedForeground }]}>
            {venue.description}
          </Text>

          <View style={[styles.plannerPreviewAddress, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
            <PandaIcon name="map-pin" size={18} color={colors.green700} />
            <View style={styles.plannerPreviewAddressCopy}>
              <Text style={[styles.plannerPreviewAddressText, { color: colors.foreground }]}>{displayedAddress}</Text>
              <Text style={[styles.plannerPreviewWalk, { color: colors.mutedForeground }]}>
                {venue.walkingTime}
              </Text>
            </View>
          </View>
          {venue.sourceAttribution ? (
            <Text style={[styles.plannerPreviewDescription, { color: colors.mutedForeground }]}>
              {venue.sourceAttribution}
            </Text>
          ) : null}

          <ConciergeTransitCard
            colors={colors}
            compact
            context={transitContext}
            onOpenRoute={onOpenTransitRoute}
            onRetry={onRetryTransit}
            status={transitStatus}
          />

          {isNonHospitalityVenue(venue) ? <NonHospitalityActions venue={venue} /> : <View style={styles.plannerPreviewActions}>
            <ActionButton
              label="View menu"
              icon="globe"
              background={colors.honey}
              foreground={colors.honeyInk}
              onPress={onMenu}
            />
            <ActionButton
              label="Reserve"
              icon="calendar"
              background={colors.green800}
              foreground={colors.primaryForeground}
              onPress={onReservation}
            />
            <ActionButton
              label="Directions"
              icon="navigate"
              background={colors.green700}
              foreground={colors.primaryForeground}
              onPress={onDirections}
            />
          </View>}

          <Pressable
            accessibilityLabel="Back to the same Panda planner"
            accessibilityRole="button"
            onPress={onBack}
            style={({ pressed }) => [
              styles.plannerReturnButton,
              { backgroundColor: '#FFFBF1', borderColor: colors.goldLine },
              pressed && styles.pressed,
            ]}
          >
            <PandaIcon name="arrow-left" size={17} color={colors.green800} />
            <Text style={[styles.plannerReturnText, { color: colors.green800 }]}>Back to Planner</Text>
          </Pressable>
        </ScrollView>
      </View>
    </View>
  );
}

function PandaRatingBadge({
  colors,
  rating,
}: {
  colors: ReturnType<typeof useColors>;
  rating: string;
}) {
  const filledStars = Math.max(0, Math.min(5, Math.round(Number.parseFloat(rating))));

  return (
    <View
      accessibilityLabel={`Panda rating ${rating} out of 5`}
      style={[styles.pandaRatingBadge, { backgroundColor: colors.goldSoft, borderColor: colors.goldLine }]}
    >
      <Text style={[styles.pandaRatingLabel, { color: colors.honeyInk }]}>PANDA</Text>
      <View style={styles.pandaRatingStars}>
        {Array.from({ length: 5 }).map((_, index) => (
          <Text
            key={index}
            style={[styles.pandaRatingStar, { color: index < filledStars ? colors.goldDeep : colors.goldLine }]}
          >
            {index < filledStars ? '★' : '☆'}
          </Text>
        ))}
      </View>
      <Text style={[styles.pandaRatingValue, { color: colors.honeyInk }]}>{rating}</Text>
    </View>
  );
}

function ConciergeTransitCard({
  colors,
  compact = false,
  context,
  onOpenRoute,
  onRetry,
  status,
}: {
  colors: ReturnType<typeof useColors>;
  compact?: boolean;
  context: TransitContext | null;
  onOpenRoute: () => void;
  onRetry: () => void;
  status: TransitStatus;
}) {
  if (status === 'idle') return null;

  const rawTransitSteps = context?.transitRoute?.steps;
  const transitSteps = Array.isArray(rawTransitSteps)
    ? rawTransitSteps.filter((step) => step?.mode === 'TRANSIT')
    : [];
  const vehicleType = transitSteps[0]?.vehicleType;
  const vehicle = typeof vehicleType === 'string' ? vehicleType : '';
  const vehicleSymbol = vehicle === 'BUS' ? '🚌' : vehicle === 'FERRY' ? '⛴' : '🚆';
  const vehicleLabel = vehicle === 'BUS' ? 'Bus' : vehicle === 'FERRY' ? 'Boat' : 'Public transport';
  const timingSource = context?.transitRoute?.timingSource ?? context?.timingSource;
  const hasFreshLive = timingSource === 'tfl_live' || transitSteps.some((step) => {
    if (typeof step.liveDepartureTime !== 'string' || typeof step.liveUpdatedAt !== 'string') return false;
    const age = Date.now() - Date.parse(step.liveUpdatedAt);
    return Number.isFinite(age) && age >= 0 && age < 60_000;
  });
  const hasWalkRecommendation = context?.recommendation === 'walk';
  const originNameValue = context?.originStation?.name;
  const destinationNameValue = context?.destinationStation?.name;
  const originName = typeof originNameValue === 'string' ? originNameValue.trim() : '';
  const destinationName = typeof destinationNameValue === 'string' ? destinationNameValue.trim() : '';
  const hasStationRoute = Boolean(originName && destinationName);
  const walkDistance = context?.venueWalk?.distanceMeters;
  const walkMinutes = context?.venueWalk?.durationMinutes;
  const venueWalkLabel = typeof walkDistance === 'number' && Number.isFinite(walkDistance) && walkDistance >= 0
    && typeof walkMinutes === 'number' && Number.isFinite(walkMinutes) && walkMinutes >= 0
    ? Math.round(walkMinutes) + ' min walk · ' + (walkDistance < 1000
      ? Math.round(walkDistance) + ' m'
      : (walkDistance / 1000).toFixed(1) + ' km')
    : 'Nearest rail or Underground station';
  const routeMinutes = context?.transitRoute?.durationMinutes;
  const liveSourceLabel = timingSource === 'tfl_live'
    ? 'Live TfL departure'
    : hasFreshLive ? 'Live departure' : 'Google estimate';
  const liveRouteLabel = context?.transitRoute && typeof routeMinutes === 'number' && Number.isFinite(routeMinutes) && routeMinutes >= 0
    ? vehicleSymbol + ' ' + vehicleLabel + ' · ' + Math.round(routeMinutes) + ' min · ' + liveSourceLabel
    : null;

  const actionable = hasStationRoute || hasWalkRecommendation || status === 'permission-denied' || status === 'unavailable' || status === 'ready';
  const actionLabel = hasWalkRecommendation
    ? 'Open walking directions in Panda'
    : hasStationRoute
      ? 'Open transit directions from ' + originName + ' to ' + destinationName
    : status === 'permission-denied'
      ? 'Allow location to find live transit information'
      : 'Retry live transit information';
  const recommendationReason = typeof context?.recommendationReason === 'string' && context.recommendationReason.trim()
    ? context.recommendationReason.trim()
    : 'This venue is close enough to walk.';
  const directWalkMinutes = context?.directWalk?.durationMinutes;

  if (hasWalkRecommendation) {
    return (
      <Pressable
        accessibilityLabel={actionLabel}
        accessibilityRole="button"
        onPress={onOpenRoute}
        style={({ pressed }) => [
          styles.transitCard,
          { backgroundColor: colors.secondary, borderColor: colors.border },
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.transitTitleRow}>
          <PandaIcon name="walk" size={20} color={colors.green700} />
          <Text style={[styles.transitTitle, { color: colors.foreground }]}>
            {context?.directWalk ? 'Walking is the better option' : 'You’re very close'}
          </Text>
        </View>
        <Text style={[styles.transitStatusText, { color: colors.foreground }]}>
          {recommendationReason}{typeof directWalkMinutes === 'number' && Number.isFinite(directWalkMinutes) && directWalkMinutes >= 0
            ? ' · ' + Math.round(directWalkMinutes) + ' min walk'
            : ''}
        </Text>
        <Text style={[styles.transitActionText, { color: colors.goldDeep }]}>Start walking in Panda →</Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      accessibilityLabel={actionLabel}
      accessibilityRole={actionable ? 'button' : undefined}
      disabled={!actionable}
      onPress={hasStationRoute ? onOpenRoute : onRetry}
      style={({ pressed }) => [
        styles.transitCard,
        compact && styles.transitCardCompact,
        { backgroundColor: colors.secondary, borderColor: colors.border },
        actionable && styles.transitCardActionable,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.transitTitleRow}>
        <PandaIcon name="map" size={15} color={colors.green700} />
        <Text style={[styles.transitTitle, { color: colors.green800 }]}>
          {hasFreshLive ? 'LIVE DEPARTURES' : 'TRANSIT DIRECTIONS'}
        </Text>
      </View>

      {status === 'loading' ? (
        <View style={styles.transitStatusRow}>
          <ActivityIndicator color={colors.green700} size="small" />
          <Text style={[styles.transitStatusText, { color: colors.mutedForeground }]}>
            Finding the nearest stations…
          </Text>
        </View>
      ) : status === 'permission-denied' ? (
        <>
          <Text style={[styles.transitStatusText, { color: colors.mutedForeground }]}>
            Allow location access to see your live station-to-venue route.
          </Text>
          <Text style={[styles.transitActionText, { color: colors.goldDeep }]}>Tap to allow location</Text>
        </>
      ) : hasStationRoute ? (
        <>
          <View style={styles.transitPoint}>
            <View style={[styles.transitPointIcon, { backgroundColor: colors.mint100 }]}>
              <Text style={styles.transitEmoji}>📍</Text>
            </View>
            <View style={styles.transitPointCopy}>
              <Text style={[styles.transitPointLabel, { color: colors.mutedForeground }]}>BOARD {vehicleLabel.toUpperCase()}</Text>
              <Text style={[styles.transitPointName, { color: colors.foreground }]}>{originName}</Text>
            </View>
          </View>
          <View style={[styles.transitConnector, { backgroundColor: colors.goldLine }]} />
          <View style={styles.transitPoint}>
            <View style={[styles.transitPointIcon, { backgroundColor: colors.goldSoft }]}>
              <Text style={styles.transitEmoji}>🎯</Text>
            </View>
            <View style={styles.transitPointCopy}>
              <Text style={[styles.transitPointLabel, { color: colors.mutedForeground }]}>VENUE’S NEAREST STATION</Text>
              <Text style={[styles.transitPointName, { color: colors.foreground }]}>{destinationName}</Text>
              <Text style={[styles.transitWalk, { color: colors.green700 }]}>{venueWalkLabel}</Text>
            </View>
          </View>
           {liveRouteLabel ? (
             <View style={[styles.transitRouteSummary, { backgroundColor: colors.card, borderColor: colors.border }]}>
               <PandaIcon name="navigate" size={14} color={colors.green700} />
               <Text style={[styles.transitRouteSummaryText, { color: colors.foreground }]}>{liveRouteLabel}</Text>
             </View>
           ) : null}
        </>
      ) : (
        <>
          <Text style={[styles.transitStatusText, { color: colors.mutedForeground }]}>
            Live station information is unavailable for this venue right now.
          </Text>
          <Text style={[styles.transitActionText, { color: colors.goldDeep }]}>Tap to try again</Text>
        </>
      )}
      {status === 'ready' ? (
        <Text style={[styles.transitActionText, { color: colors.goldDeep }]}>Get directions in Panda →</Text>
      ) : null}
    </Pressable>
  );
}

// -----------------------------------------------------------------------------
// Photo Gallery Modal
// -----------------------------------------------------------------------------
function PhotoGallery({
  venue,
  photos,
  visible,
  active,
  width,
  insets,
  onActiveChange,
  onClose,
}: {
  venue: Venue;
  photos: VenuePhotoItem[];
  visible: boolean;
  active: number;
  width: number;
  insets: ReturnType<typeof useSafeAreaInsets>;
  onActiveChange: (index: number) => void;
  onClose: () => void;
}) {
  const { height } = useWindowDimensions();
  const colors = useColors();

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="fade" transparent={false} onRequestClose={onClose}>
      <StatusBar style="dark" backgroundColor={colors.ivory} translucent={false} />
      <View style={[styles.gallery, { backgroundColor: colors.ivory }]}>
        <UniversalSwiper
          photos={photos}
          activeIndex={active}
          width={width}
          height={height}
          contentFit="contain"
          backdropColor={colors.ivory}
          centerForeground
          onIndexChange={onActiveChange}
        />

        {/* Top Controls */}
        <View
          style={[
            styles.galleryTop,
            { paddingTop: Platform.OS === 'web' ? 24 : Math.max(20, insets.top) },
          ]}
        >
          <BoutiqueCloseButton
            accessibilityLabel="Close gallery"
            onPress={onClose}
            colors={colors}
            testID="gallery-close"
            containerStyle={styles.galleryCloseBtn}
          />
        </View>

        {/* Bottom Attribution */}
        <View
          style={[
            styles.galleryBottom,
            { paddingBottom: Platform.OS === 'web' ? 32 : Math.max(32, insets.bottom + 10) },
          ]}
        >
          <View style={styles.galleryBottomWrapper}>
            <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />
            <View style={styles.galleryBottomInner}>
              <Text
                style={[
                  styles.galleryVenueName,
                  { color: venue.premium ? colors.goldLine : colors.primaryForeground },
                ]}
                numberOfLines={1}
              >
                {venue.name}
              </Text>
              <Text style={styles.galleryAttribution} numberOfLines={2}>
                Photo by {photos[active]?.attribution || 'Unknown'}
              </Text>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// -----------------------------------------------------------------------------
// Universal Swiper (Web PanResponder + Native ScrollView)
// -----------------------------------------------------------------------------
function photoUriAtSize(uri: string, dimension: number) {
  if (!uri.includes('/api/place-photo') && !uri.includes('/api/partner/venues/')) return uri;
  const maxParameter = /([?&]max=)\d+/;
  if (maxParameter.test(uri)) return uri.replace(maxParameter, `$1${dimension}`);
  return `${uri}${uri.includes('?') ? '&' : '?'}max=${dimension}`;
}

function UniversalSwiper({
  photos,
  activeIndex,
  width,
  height,
  onIndexChange,
  onPhotoTap,
  contentFit = 'cover',
  backdropColor,
  centerForeground = false,
}: {
  photos: VenuePhotoItem[];
  activeIndex: number;
  width: number;
  height: DimensionValue;
  onIndexChange: (idx: number) => void;
  onPhotoTap?: () => void;
  contentFit?: 'cover' | 'contain';
  backdropColor?: string;
  centerForeground?: boolean;
}) {
  const isWeb = Platform.OS === 'web';
  const colors = useColors();
  const scrollRef = useRef<ScrollView>(null);
  const lastIndex = useRef(activeIndex);
  const [requestedPhotoUris, setRequestedPhotoUris] = useState<ReadonlySet<string>>(() => new Set());
  const [fallbackPhotoUris, setFallbackPhotoUris] = useState<ReadonlyMap<string, string>>(() => new Map());

  useEffect(() => {
    setRequestedPhotoUris(previous => {
      const next = new Set(previous);
      photos.forEach((photo, index) => {
        if (shouldLoadGalleryPhoto(index, activeIndex)) next.add(photo.uri);
      });
      return next.size === previous.size ? previous : next;
    });
  }, [activeIndex, photos]);

  // Sync index externally on native
  useEffect(() => {
    if (!isWeb && scrollRef.current && lastIndex.current !== activeIndex) {
      scrollRef.current.scrollTo({ x: activeIndex * width, animated: false });
      lastIndex.current = activeIndex;
    }
  }, [activeIndex, width, isWeb]);

  const renderPhoto = (photo: VenuePhotoItem, index: number) => {
    const loadPhoto = shouldLoadGalleryPhoto(index, activeIndex) || requestedPhotoUris.has(photo.uri);
    const dimension = contentFit === 'contain' ? 1600 : 1200;
    const imageUri = photoUriAtSize(photo.uri, dimension);
    const fallbackUri = photo.fallbackUri ? photoUriAtSize(photo.fallbackUri, dimension) : undefined;
    const currentImageUri = fallbackPhotoUris.get(photo.uri) ?? imageUri;
    const handleImageError = () => {
      if (!fallbackUri || currentImageUri === fallbackUri) return;
      setFallbackPhotoUris(previous => {
        if (previous.get(photo.uri) === fallbackUri) return previous;
        const next = new Map(previous);
        next.set(photo.uri, fallbackUri);
        return next;
      });
    };
    return (
    <Pressable
      accessibilityLabel={`Photo ${index + 1}`}
      key={`${photo.uri}-${index}`}
      style={{ width, height, backgroundColor: backdropColor ?? colors.ivory }}
      onPress={onPhotoTap}
    >
      {loadPhoto ? centerForeground ? (
        <View pointerEvents="none" style={styles.galleryForegroundFrame}>
          <Image
            key={currentImageUri}
            source={{ uri: currentImageUri }}
            onError={handleImageError}
            cachePolicy="none"
            priority="high"
            contentFit={contentFit}
            contentPosition="center"
            transition={0}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          />
        </View>
      ) : (
        <Image
          key={currentImageUri}
          source={{ uri: currentImageUri }}
          onError={handleImageError}
          cachePolicy="none"
          priority="high"
          contentFit={contentFit}
          contentPosition={contentFit === 'contain' ? 'center' : 'center'}
          transition={0}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
      ) : null}
    </Pressable>
    );
  };

  if (isWeb) {
    const pan = useRef(new Animated.Value(-activeIndex * width)).current;
    const indexRef = useRef(activeIndex);

    // Sync index externally on web
    useEffect(() => {
      if (indexRef.current !== activeIndex) {
        Animated.spring(pan, {
          toValue: -activeIndex * width,
          useNativeDriver: false,
        }).start();
        indexRef.current = activeIndex;
      }
    }, [activeIndex, width, pan]);

    const panResponder = useRef(
      PanResponder.create({
        onMoveShouldSetPanResponder: (evt, gestureState) => Math.abs(gestureState.dx) > 10,
        onMoveShouldSetPanResponderCapture: (evt, gestureState) =>
          Math.abs(gestureState.dx) > 8 && Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onPanResponderGrant: () => {
          pan.stopAnimation();
          pan.extractOffset();
        },
        onPanResponderMove: Animated.event([null, { dx: pan }], { useNativeDriver: false }),
        onPanResponderRelease: (evt, gestureState) => {
          pan.flattenOffset();
          let newIndex = indexRef.current;
          if (gestureState.dx > 50 && newIndex > 0) {
            newIndex--;
          } else if (gestureState.dx < -50 && newIndex < photos.length - 1) {
            newIndex++;
          }

          Animated.spring(pan, {
            toValue: -newIndex * width,
            useNativeDriver: false,
            bounciness: 0,
            speed: 20,
          }).start();

          if (newIndex !== indexRef.current) {
            indexRef.current = newIndex;
            onIndexChange(newIndex);
          }
        },
        onPanResponderTerminate: () => {
          pan.flattenOffset();
          Animated.spring(pan, {
            toValue: -indexRef.current * width,
            useNativeDriver: false,
            bounciness: 0,
            speed: 20,
          }).start();
        },
        onPanResponderTerminationRequest: () => false,
      })
    ).current;

    return (
      <View
        style={[{ width, height, overflow: 'hidden' }, { cursor: 'grab' as any }]}
        {...panResponder.panHandlers}
      >
        <Animated.View style={{ flexDirection: 'row', transform: [{ translateX: pan }] }}>
          {photos.map(renderPhoto)}
        </Animated.View>
      </View>
    );
  }

  return (
    <ScrollView
      ref={scrollRef}
      horizontal
      pagingEnabled
      bounces={false}
      showsHorizontalScrollIndicator={false}
      style={{ width, height }}
      onMomentumScrollEnd={(e) => {
        const newIdx = Math.round(e.nativeEvent.contentOffset.x / width);
        lastIndex.current = newIdx;
        onIndexChange(newIdx);
      }}
    >
      {photos.map(renderPhoto)}
    </ScrollView>
  );
}

// -----------------------------------------------------------------------------
// Small Shared Components
// -----------------------------------------------------------------------------
function MetaChip({
  label,
  icon,
  background,
  foreground,
  refined = false,
  fontFamily,
}: {
  label: string;
  icon?: PandaIconName;
  background: string;
  foreground: string;
  refined?: boolean;
  fontFamily?: string;
}) {
  return (
    <View style={[styles.chip, refined && styles.editorialChip, { backgroundColor: background }]}>
      {icon && <PandaIcon name={icon} size={13} color={foreground} />}
      <Text style={[styles.chipText, refined && styles.editorialChipText, { color: foreground }, fontFamily ? { fontFamily } : undefined]}>{label}</Text>
    </View>
  );
}

function ActionButton({
  label,
  icon,
  background,
  foreground,
  full = false,
  onPress,
  refined = false,
  fontFamily,
}: {
  label: string;
  icon: PandaIconName;
  background: string;
  foreground: string;
  full?: boolean;
  onPress: () => void;
  refined?: boolean;
  fontFamily?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        refined && styles.editorialAction,
        full && styles.actionFull,
        { backgroundColor: background },
        pressed && styles.pressed,
      ]}
    >
      <PandaIcon name={icon} size={refined ? 17 : 19} color={foreground} />
      <Text style={[styles.actionText, refined && styles.editorialActionText, { color: foreground }, fontFamily ? { fontFamily } : undefined]}>{label}</Text>
    </Pressable>
  );
}

function openExternal(url: string) {
  Linking.openURL(url).catch(() =>
    Alert.alert('Unable to open', 'This link could not be opened on this device.'),
  );
}

function BoutiqueCloseButton({
  accessibilityLabel,
  onPress,
  colors,
  testID,
  containerStyle,
  round = false,
}: {
  accessibilityLabel: string;
  onPress: () => void;
  colors: ReturnType<typeof useColors>;
  testID?: string;
  containerStyle?: StyleProp<ViewStyle>;
  round?: boolean;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [styles.boutiqueClose, containerStyle, pressed && styles.pressed]}
    >
      <View style={[styles.boutiqueCloseInner, round && styles.editorialClose, { backgroundColor: colors.ivory, borderColor: colors.goldLine }]}>
        {!round && <BlurView intensity={46} tint="light" style={StyleSheet.absoluteFill} />}
        <PandaIcon name="x" size={21} color={colors.green900} />
      </View>
    </Pressable>
  );
}

// -----------------------------------------------------------------------------
// Styles
// -----------------------------------------------------------------------------
const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  plannerPreviewScreen: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  plannerBackdrop: {
    ...StyleSheet.absoluteFillObject,
    overflow: 'hidden',
  },
  plannerBackdropContent: {
    flex: 1,
    opacity: 0.72,
    paddingHorizontal: 18,
    paddingTop: 44,
  },
  plannerBackdropHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 15,
  },
  plannerBackdropTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 22,
  },
  plannerBackdropSubtitle: {
    fontFamily: 'Inter_500Medium',
    fontSize: 10,
    marginTop: 3,
  },
  plannerBackdropClose: {
    alignItems: 'center',
    borderRadius: 999,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  plannerBackdropModes: {
    borderRadius: 14,
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'space-between',
    padding: 4,
  },
  plannerBackdropMode: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 9,
    paddingHorizontal: 6,
    paddingVertical: 9,
  },
  plannerBackdropModeActive: {
    borderRadius: 10,
    color: '#FFFFFF',
    fontFamily: 'Inter_700Bold',
    fontSize: 9,
    paddingHorizontal: 9,
    paddingVertical: 9,
  },
  plannerBackdropStop: {
    alignItems: 'center',
    borderRadius: 16,
    flexDirection: 'row',
    marginTop: 15,
    minHeight: 85,
    padding: 6,
  },
  plannerBackdropPhoto: {
    borderRadius: 11,
    height: 73,
    overflow: 'hidden',
    width: 78,
  },
  plannerBackdropStopCopy: {
    flex: 1,
    marginLeft: 10,
  },
  plannerBackdropStopLabel: {
    fontFamily: 'Inter_700Bold',
    fontSize: 9,
  },
  plannerBackdropStopName: {
    fontFamily: 'Inter_700Bold',
    fontSize: 12,
    marginTop: 4,
  },
  plannerBackdropStopMeta: {
    fontFamily: 'Inter_500Medium',
    fontSize: 9,
    marginTop: 5,
  },
  plannerBackdropVeil: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(214, 235, 217, 0.62)',
  },
  plannerPreviewCard: {
    borderRadius: 28,
    borderWidth: 1,
    elevation: 18,
    height: '72%',
    maxHeight: 640,
    overflow: 'hidden',
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.24,
    shadowRadius: 26,
    width: '94%',
  },
  plannerPreviewHero: {
    height: 190,
    overflow: 'hidden',
    position: 'relative',
  },
  plannerHeroCopy: {
    bottom: 15,
    left: 18,
    position: 'absolute',
    right: 18,
  },
  plannerHeroEyebrow: {
    color: '#F5D98C',
    fontFamily: 'Inter_700Bold',
    fontSize: 8,
    letterSpacing: 1.2,
  },
  plannerHeroTitle: {
    color: '#FFFFFF',
    fontFamily: 'Inter_700Bold',
    fontSize: 22,
    letterSpacing: -0.4,
    marginTop: 4,
  },
  plannerPreviewPagination: {
    bottom: 17,
    flexDirection: 'row',
    gap: 5,
    position: 'absolute',
    right: 18,
  },
  plannerPreviewDot: {
    borderRadius: 999,
    height: 6,
    width: 6,
  },
  plannerPreviewDotActive: {
    width: 17,
  },
  plannerPreviewContent: {
    paddingBottom: 18,
    paddingHorizontal: 18,
    paddingTop: 15,
  },
  plannerPreviewChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  plannerPreviewType: {
    fontFamily: 'Inter_700Bold',
    fontSize: 11,
    marginTop: 13,
  },
  plannerPreviewDescription: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 6,
  },
  plannerPreviewAddress: {
    alignItems: 'flex-start',
    borderRadius: 16,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
    padding: 12,
  },
  plannerPreviewAddressCopy: {
    flex: 1,
  },
  plannerPreviewAddressText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 11,
    lineHeight: 16,
  },
  plannerPreviewWalk: {
    fontFamily: 'Inter_500Medium',
    fontSize: 10,
    marginTop: 5,
  },
  plannerPreviewActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  transitCard: {
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  transitCardCompact: {
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  transitCardActionable: {
    borderWidth: 1.5,
  },
  transitTitleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 7,
    marginBottom: 11,
  },
  transitTitle: {
    flex: 1,
    fontFamily: 'Inter_700Bold',
    fontSize: 9,
    letterSpacing: 1.05,
  },
  pandaRatingCard: {
    alignItems: 'center',
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
    marginBottom: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  pandaRatingCopy: { flex: 1, minWidth: 0 },
  pandaRatingTitle: { fontSize: 13, lineHeight: 18, fontWeight: '700' },
  pandaRatingCaption: { fontSize: 10, lineHeight: 15 },
  pandaRatingBadge: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 5,
  },
  pandaRatingLabel: {
    fontFamily: 'Inter_700Bold',
    fontSize: 7,
    letterSpacing: 0.65,
  },
  pandaRatingStars: {
    flexDirection: 'row',
    gap: 1,
  },
  pandaRatingStar: {
    fontFamily: 'Inter_700Bold',
    fontSize: 9,
    lineHeight: 10,
  },
  pandaRatingValue: {
    fontFamily: 'Inter_700Bold',
    fontSize: 10,
  },
  transitLivePill: {
    alignItems: 'center',
    borderRadius: 999,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  transitLiveDot: {
    borderRadius: 999,
    height: 5,
    width: 5,
  },
  transitLiveText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 8,
  },
  transitStatusRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 9,
  },
  transitStatusText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 11,
    lineHeight: 16,
  },
  transitActionText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 10,
    marginTop: 8,
  },
  transitPoint: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  transitPointIcon: {
    alignItems: 'center',
    borderRadius: 999,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  transitEmoji: {
    fontSize: 13,
  },
  transitPointCopy: {
    flex: 1,
    minWidth: 0,
  },
  transitPointLabel: {
    fontFamily: 'Inter_700Bold',
    fontSize: 8,
    letterSpacing: 0.75,
  },
  transitPointName: {
    fontFamily: 'Inter_700Bold',
    fontSize: 12,
    marginTop: 2,
  },
  transitWalk: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 9,
    marginTop: 3,
  },
  transitConnector: {
    height: 12,
    marginLeft: 13,
    marginVertical: 2,
    width: 2,
  },
  transitRouteSummary: {
    alignItems: 'center',
    borderRadius: 11,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 7,
    marginTop: 10,
    paddingHorizontal: 9,
    paddingVertical: 8,
  },
  transitRouteSummaryText: {
    flex: 1,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 9,
    lineHeight: 13,
  },
  plannerReturnButton: {
    alignSelf: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 15,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    marginTop: 15,
    minHeight: 48,
    minWidth: 190,
    paddingHorizontal: 22,
  },
  plannerReturnText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 13,
  },
  detailsPanel: {
    flex: 1,
    marginTop: -26,
    minHeight: 0,
    zIndex: 2,
  },
  detailsScroll: {
    flex: 1,
    minHeight: 0,
  },
  pinnedHeader: {
    borderTopLeftRadius: 29,
    borderTopRightRadius: 29,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 21,
    paddingTop: 11,
    paddingBottom: 12,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.055,
    shadowRadius: 14,
    elevation: 2,
    zIndex: 3,
  },
  detailsContent: {
    paddingHorizontal: 21,
  },
  floatingClose: {
    position: 'absolute',
    right: 16,
    zIndex: 10,
  },
  boutiqueClose: {
    alignItems: 'center',
    height: 50,
    justifyContent: 'center',
    width: 50,
  },
  boutiqueCloseInner: {
    alignItems: 'center',
    borderRadius: 14,
    borderWidth: 1,
    elevation: 5,
    height: 38,
    justifyContent: 'center',
    overflow: 'hidden',
    shadowColor: '#062E22',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 7,
    width: 38,
  },
  heroOverlay: {
    position: 'absolute',
    bottom: 48,
    left: 24,
    right: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pagination: {
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
  },
  dot: {
    height: 6,
    borderRadius: 3,
  },
  heroFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroFallbackText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 78,
  },
  body: {
    marginTop: -32,
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 12,
  },
  gripContainer: {
    alignItems: 'center',
    marginBottom: 12,
  },
  grip: {
    width: 40,
    height: 5,
    borderRadius: 3,
    opacity: 0.6,
  },
  premiumLabel: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    gap: 6,
    marginTop: 12,
    marginBottom: 10,
    elevation: 2,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.16,
    shadowRadius: 5,
  },
  premiumLabelText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.3,
  },
  title: {
    fontFamily: 'serif',
    fontSize: 28,
    fontWeight: '400',
    lineHeight: 32,
    letterSpacing: -0.7,
    marginBottom: 12,
  },
  venueTitleRow: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  editorialHeading: { flex: 1, minWidth: 0 },
  editorialKicker: { fontSize: 9, lineHeight: 13, letterSpacing: 1.8, marginBottom: 7 },
  editorialTitle: { fontSize: 30, lineHeight: 39, fontWeight: '700', letterSpacing: -0.7 },
  editorialPrice: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#D7C8A7',
    paddingHorizontal: 11,
    paddingVertical: 9,
    marginTop: 3,
  },
  editorialPriceText: { fontSize: 12, letterSpacing: 0.5 },
  editorialPremium: { marginTop: 0, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  paidPremiumRule: { position: 'absolute', top: 0, left: 30, right: 30, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, height: 3, opacity: 0.9 },
  paidPremiumLabel: { borderWidth: 1, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.22, shadowRadius: 6, elevation: 3 },
  paidPremiumUnderline: { width: 34, height: 2, borderRadius: 2, marginTop: 6 },
  editorialHeroOverlay: { left: 17, right: 18, bottom: 42, alignItems: 'flex-end', gap: 12 },
  heroCaptionBlock: { flex: 1, minWidth: 0, gap: 8, alignItems: 'flex-start' },
  heroCredit: { borderRadius: 5, paddingHorizontal: 7, paddingVertical: 4, maxWidth: '100%' },
  heroCreditText: { fontSize: 8 },
  heroCaption: { fontSize: 16, lineHeight: 20 },
  editorialChip: {
    minHeight: 30,
    paddingHorizontal: 9,
    paddingVertical: 6,
    gap: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(23,59,48,0.09)',
  },
  editorialChipText: { fontSize: 11, lineHeight: 16 },
  editorialContext: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 14, shadowOpacity: 0, elevation: 0, marginBottom: 12 },
  editorialDescription: { fontSize: 14, lineHeight: 21, marginBottom: 13 },
  editorialAddressIcon: { width: 38, height: 38, borderRadius: 13 },
  editorialAddress: { fontSize: 12.5, lineHeight: 19, fontWeight: '400' },
  editorialActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6, marginBottom: 18 },
  editorialAction: { borderRadius: 15, minHeight: 49, gap: 8, paddingHorizontal: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(104,81,39,0.14)' },
  editorialActionText: { fontSize: 12.5, fontWeight: '700', letterSpacing: 0.1 },
  editorialClose: { borderRadius: 20, width: 40, height: 40 },
  venueTitle: {
    flexShrink: 0,
    includeFontPadding: true,
    marginBottom: 0,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 16,
  },
  chip: {
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  chipText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
  },
  description: {
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
    lineHeight: 21,
    marginBottom: 18,
  },
  contextPanel: {
    borderRadius: 20,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.07,
    shadowRadius: 12,
    elevation: 2,
    marginBottom: 6,
  },
  conciergeStack: {
    marginBottom: 0,
  },
  scoreCard: {
    alignItems: 'center',
    borderRadius: 17,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 8,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.11,
    shadowRadius: 7,
    elevation: 2,
  },
  scoreCardCopy: {
    alignItems: 'center',
    flexDirection: 'row',
    flex: 1,
    gap: 9,
  },
  scoreCardIcon: {
    alignItems: 'center',
    borderRadius: 14,
    height: 28,
    justifyContent: 'center',
    width: 28,
  },
  scoreCardWords: {
    flex: 1,
  },
  scoreCardTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 11,
    letterSpacing: 0.2,
  },
  scoreCardSubtitle: {
    fontFamily: 'Inter_500Medium',
    fontSize: 10,
    marginTop: 2,
  },
  scoreValue: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    paddingLeft: 8,
  },
  scoreValueText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 18,
  },
  vibeSection: {
    paddingTop: 10,
  },
  vibeSectionHeading: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  vibeSectionTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  vibeSectionSource: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 9,
  },
  vibeRow: {
    paddingRight: 10,
  },
  vibeChip: {
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 5,
    marginRight: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  vibeChipText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 11,
    fontWeight: '700',
  },
  addressRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    marginBottom: 0,
  },
  addressIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addressTextContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  address: {
    fontFamily: 'Inter_700Bold',
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingTop: 18,
  },
  action: {
    alignItems: 'center',
    borderRadius: 14,
    flex: 1,
    flexDirection: 'row',
    gap: 8,
    justifyContent: 'center',
    minHeight: 48,
    minWidth: '45%',
    paddingHorizontal: 12,
  },
  actionFull: {
    flexBasis: '100%',
  },
  actionText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.985 }],
  },
  notFound: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  notFoundTitle: {
    fontFamily: 'Inter_700Bold',
    fontSize: 20,
  },
  primaryAction: {
    borderRadius: 999,
    marginTop: 18,
    paddingHorizontal: 24,
    paddingVertical: 14,
  },
  primaryActionText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
  gallery: {
    flex: 1,
  },
  galleryTop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 20,
    zIndex: 10,
  },
  galleryCloseBtn: {
    marginRight: -3,
  },
  galleryBottom: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'flex-start',
    paddingHorizontal: 18,
    zIndex: 10,
  },
  galleryBottomWrapper: {
    alignSelf: 'flex-start',
    borderRadius: 16,
    maxWidth: '84%',
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  galleryBottomInner: {
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  galleryForegroundFrame: {
    position: 'absolute',
    top: '11%',
    right: '7%',
    bottom: '23%',
    left: '7%',
    overflow: 'hidden',
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,253,248,0.28)',
    backgroundColor: 'transparent',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 12 },
    elevation: 5,
  },
  galleryVenueName: {
    fontFamily: 'serif',
    fontSize: 17,
    fontWeight: '400',
    letterSpacing: -0.3,
    lineHeight: 21,
    marginBottom: 2,
  },
  galleryAttribution: {
    color: '#A0AAB2',
    fontFamily: 'Inter_500Medium',
    fontSize: 11,
    lineHeight: 15,
  },
});
