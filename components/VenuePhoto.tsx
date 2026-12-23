import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { PANDA_PRODUCTION_API } from '@/constants/services';
import { getVenue } from '@/data/venues';
import type { Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import { useVenuePhotoVisibility, type VenuePhotoVisibilitySurface } from '@/hooks/useVenuePhotoVisibility';
import { getBangingPhotoFallbackUris, getBangingPhotoUri } from '@/utils/banging-photo-urls';
import { PHOTO_VISIBILITY_START_FALLBACK_MS } from '@/utils/photo-load-recovery';
import {
  safeStayPhotoSources,
  safeVenuePhotoData,
  safeVenuePhotoLimit,
  safeVenuePhotoRequestLimit,
} from '@/utils/venue-photo-data';
import { VenuePhotoCarousel } from './VenuePhotoCarousel';

export type VenuePhotoItem = {
  uri: string;
  attribution: string;
  fallbackUri?: string;
  previewUri?: string;
};

export type VenuePhotoCachePolicy = 'none' | 'disk' | 'memory' | 'memory-disk';
export type VenuePhotoRequestPriority = 'low' | 'high';

const MAX_VENUE_PHOTOS = 10;

export function venuePhotoLimit(venue: Venue) {
  return safeVenuePhotoLimit(safeVenuePhotoData(venue));
}

export function venuePhotosFor(
  venueOrId: Venue | string,
  useDirectPhotoName = false,
  maxDimension = 900,
): VenuePhotoItem[] {
  const venue = typeof venueOrId === 'string' ? getVenue(venueOrId) : venueOrId;
  if (!venue) return [];
  if (venue.source === 'openstreetmap' || venue.id.startsWith('osm:')) return [];
  const photoData = safeVenuePhotoData(venue);
  if (venue.category === 'Stay' && photoData.photoUris.length) {
    return safeStayPhotoSources(venue).map(photo => {
      if (photo.kind === 'uri') {
        return {
          uri: photo.uri,
          previewUri: photo.uri,
          attribution: photo.attribution || venue.name,
        };
      }
      return {
        uri: getBangingPhotoUri(PANDA_PRODUCTION_API, venue.id, photo.index, photo.name, true, maxDimension),
        previewUri: getBangingPhotoUri(PANDA_PRODUCTION_API, venue.id, photo.index, photo.name, true, 400),
        fallbackUri: getBangingPhotoUri(
          PANDA_PRODUCTION_API,
          venue.id,
          photo.index,
          photo.name,
          true,
          Math.min(maxDimension, 320),
        ),
        attribution: photo.attribution || venue.name,
      };
    });
  }
  if (photoData.photoUris.length && !photoData.photoNames.length && !photoData.photoName) {
    return photoData.photoUris.slice(0, MAX_VENUE_PHOTOS).map(photo => ({
      ...photo,
      previewUri: photo.uri,
    }));
  }
  const venueId = venue.id;
  const count = safeVenuePhotoRequestLimit(venue);
  return Array.from({ length: count }, (_, index) => {
    const photoName = photoData.photoNames[index]?.name || (index === 0 ? photoData.photoName : undefined);
    const storedPath = index === 0 ? photoData.primaryPhotoPath : undefined;
    const storedPathUri = storedPath
      ? /^https?:\/\//i.test(storedPath)
        ? storedPath
        : `${PANDA_PRODUCTION_API}${storedPath.startsWith('/') ? '' : '/'}${storedPath}`
      : undefined;
    const uri = photoName
      ? getBangingPhotoUri(PANDA_PRODUCTION_API, venueId, index, photoName, true, maxDimension)
      : useDirectPhotoName
      ? getBangingPhotoUri(PANDA_PRODUCTION_API, venueId, index, undefined, true, maxDimension)
      : storedPathUri || getBangingPhotoUri(PANDA_PRODUCTION_API, venueId, index, undefined, false, maxDimension);
    const previewUri = photoName
      ? getBangingPhotoUri(PANDA_PRODUCTION_API, venueId, index, photoName, true, 400)
      : useDirectPhotoName
      ? getBangingPhotoUri(PANDA_PRODUCTION_API, venueId, index, undefined, true, 400)
      : storedPathUri || getBangingPhotoUri(PANDA_PRODUCTION_API, venueId, index, undefined, false, 400);
    return {
      uri,
      previewUri,
      ...(photoName ? {
        fallbackUri: getBangingPhotoUri(
          PANDA_PRODUCTION_API,
          venueId,
          index,
          photoName,
          true,
          Math.min(maxDimension, 320),
        ),
      } : {}),
      attribution: photoData.photoNames[index]?.attribution
        || photoData.photoAttributions[index]
        || photoData.photoAttributions[0]
        || venue.name,
    };
  });
}

export function VenuePhoto({
  venueId,
  venueName,
  venue,
  height,
  contentFit = 'cover',
  transition = 160,
  showPreview = false,
  placeholderMode = 'initial',
  preferDirectPhotoNames = false,
  maxDimension = 900,
  cachePolicy = 'memory',
  photoVisibilitySurface,
  prefetchAdjacentPhotos = false,
  showPagination = true,
  onFirstPhotoLoad,
  onIndexChange,
}: {
  venueId: string;
  venueName: string;
  venue?: Venue;
  height: number;
  contentFit?: 'cover' | 'contain';
  transition?: number;
  showPreview?: boolean;
  placeholderMode?: 'initial' | 'clean';
  preferDirectPhotoNames?: boolean;
  maxDimension?: number;
  cachePolicy?: VenuePhotoCachePolicy;
  photoVisibilitySurface?: VenuePhotoVisibilitySurface;
  prefetchAdjacentPhotos?: boolean;
  showPagination?: boolean;
  onFirstPhotoLoad?: () => void;
  onIndexChange?: (index: number) => void;
}) {
  const colors = useColors();
  const photos = venuePhotosFor(venue ?? venueId, preferDirectPhotoNames, maxDimension);
  const photo = photos[0];
  const isPhotoVisible = useVenuePhotoVisibility(photoVisibilitySurface, venueId);
  const visibilityKey = venueId + ':' + (photoVisibilitySurface ?? '');
  const [visibilityFallbackKey, setVisibilityFallbackKey] = useState('');
  useEffect(() => {
    if (!photo || !photoVisibilitySurface || isPhotoVisible) return;
    const timer = setTimeout(() => setVisibilityFallbackKey(visibilityKey), PHOTO_VISIBILITY_START_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [photo?.uri, photoVisibilitySurface, isPhotoVisible, visibilityKey]);
  const mountedVisibility = useRef({
    venueId,
    surface: photoVisibilitySurface,
    started: !photoVisibilitySurface,
  });
  if (mountedVisibility.current.venueId !== venueId
    || mountedVisibility.current.surface !== photoVisibilitySurface) {
    mountedVisibility.current = {
      venueId,
      surface: photoVisibilitySurface,
      started: !photoVisibilitySurface,
    };
  }
  if (isPhotoVisible) mountedVisibility.current.started = true;
  const shouldLoadPhoto = Boolean(photo && (
    !photoVisibilitySurface || isPhotoVisible || mountedVisibility.current.started || visibilityFallbackKey === visibilityKey
  ));
  const directFallbackUris = venue
    ? getBangingPhotoFallbackUris(PANDA_PRODUCTION_API, venue.id, venue.primaryPhotoPath, maxDimension)
      .filter((uri) => uri !== photo?.uri)
    : [];
  const photoBackground = 'transparent';

  if (photo && !shouldLoadPhoto) {
    return (
      <View style={[styles.photoShell, styles.loadingPlaceholder, { height, backgroundColor: photoBackground }]} testID={'venue-photo-waiting-' + venueId}>
        <ActivityIndicator size="small" color={colors.green700} accessibilityLabel="Loading venue photo" />
      </View>
    );
  }

  if (photo) {
    const carouselPhotos = photos.map((item, index) => ({
      ...item,
      fallbackUri: item.fallbackUri ?? (index === 0 ? directFallbackUris[0] : undefined),
    }));
    return (
      <VenuePhotoCarousel
        key={`${venueId}:${photos.map(item => item.uri).join('|')}`}
        venueId={venueId}
        venueName={venueName}
        photos={carouselPhotos}
        height={height}
        contentFit={contentFit}
        transition={transition}
        showPreview={showPreview}
        cachePolicy={cachePolicy}
        requestPriority={photoVisibilitySurface && !isPhotoVisible ? 'low' : 'high'}
        prefetchAdjacentPhotos={prefetchAdjacentPhotos}
        showPagination={showPagination}
        onFirstPhotoLoad={onFirstPhotoLoad}
        onIndexChange={onIndexChange}
      />
    );
  }

  if (placeholderMode === 'clean') {
    return (
      <View style={[styles.fallback, styles.cleanFallback, { height, backgroundColor: photoBackground }]}>
        <Text style={[styles.unavailable, { color: colors.mutedForeground }]}>Photo unavailable</Text>
      </View>
    );
  }

  return (
    <View style={[styles.fallback, { height, backgroundColor: photoBackground }]}>
    <Text style={[styles.initial, { color: colors.mutedForeground }]}>{venueName.charAt(0)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  photoShell: {
    overflow: 'hidden',
    width: '100%',
  },
  loadingPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
  },
  cleanFallback: {
    paddingHorizontal: 8,
  },
  unavailable: {
    fontFamily: 'Inter_500Medium',
    fontSize: 10,
    lineHeight: 13,
    textAlign: 'center',
  },
  initial: {
    fontFamily: 'Inter_700Bold',
    fontSize: 48,
  },
});