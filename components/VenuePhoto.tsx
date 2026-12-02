import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { PANDA_PRODUCTION_API } from '@/constants/services';
import { getVenue } from '@/data/venues';
import type { Venue } from '@/data/venues';
import { useColors } from '@/hooks/useColors';
import { useVenuePhotoVisibility, type VenuePhotoVisibilitySurface } from '@/hooks/useVenuePhotoVisibility';
import { getBangingPhotoFallbackUris, getBangingPhotoUri } from '@/utils/banging-photo-urls';
import { safeVenuePhotoData, safeVenuePhotoLimit, safeVenuePhotoRequestLimit } from '@/utils/venue-photo-data';

export type VenuePhotoItem = {
  uri: string;
  attribution: string;
  fallbackUri?: string;
};

const MAX_VENUE_PHOTOS = 10;

function isTransientPhotoError(event: unknown): boolean {
  if (typeof event === 'string') return /\b429\b|\b5\d{2}\b|network|timeout|timed out|connection|reset|temporar/i.test(event);
  if (!event || typeof event !== 'object') return true;
  const payload = event as { error?: unknown; nativeEvent?: { error?: unknown } };
  const message = payload.nativeEvent?.error ?? payload.error;
  if (typeof message !== 'string' || !message.trim()) return true;
  return /\b429\b|\b5\d{2}\b|network|timeout|timed out|connection|reset|temporar/i.test(message);
}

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
  if (photoData.photoUris.length && !photoData.photoNames.length && !photoData.photoName) {
    return photoData.photoUris.slice(0, MAX_VENUE_PHOTOS);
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
    return {
      uri,
      ...(photoName ? {
        fallbackUri: `${PANDA_PRODUCTION_API}/api/partner/venues/${encodeURIComponent(venueId)}/photos/${index}/image?max=${maxDimension}`,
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
  transition = 0,
  placeholderMode = 'initial',
  preferDirectPhotoNames = false,
  maxDimension = 900,
  photoBackgroundColor,
  photoVisibilitySurface,
}: {
  venueId: string;
  venueName: string;
  venue?: Venue;
  height: number;
  transition?: number;
  placeholderMode?: 'initial' | 'clean';
  preferDirectPhotoNames?: boolean;
  maxDimension?: number;
  photoBackgroundColor?: string;
  photoVisibilitySurface?: VenuePhotoVisibilitySurface;
}) {
  const colors = useColors();
  const photo = venuePhotosFor(venue ?? venueId, preferDirectPhotoNames, maxDimension)[0];
  const isPhotoVisible = useVenuePhotoVisibility(photoVisibilitySurface, venueId);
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
    !photoVisibilitySurface || isPhotoVisible || mountedVisibility.current.started
  ));
  const directFallbackUris = venue
    ? getBangingPhotoFallbackUris(PANDA_PRODUCTION_API, venue.id, venue.primaryPhotoPath, maxDimension)
      .filter((uri) => uri !== photo?.uri)
    : [];
  const [failed, setFailed] = useState(false);
  const [retryReady, setRetryReady] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [fallbackIndex, setFallbackIndex] = useState(0);
  const photoRetryCount = useRef(0);
  const photoRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const displayUri = fallbackIndex > 0
    ? directFallbackUris[fallbackIndex - 1] ?? photo?.uri
    : photo?.uri;
  const photoBackground = photoBackgroundColor ?? colors.card;
  useEffect(() => {
    photoRetryCount.current = 0;
    if (photoRetryTimer.current) {
      clearTimeout(photoRetryTimer.current);
      photoRetryTimer.current = null;
    }
    setFailed(false);
    setFallbackIndex(0);
    setRetryReady(false);
    setRetryKey(0);
    return () => {
      if (photoRetryTimer.current) clearTimeout(photoRetryTimer.current);
    };
  }, [photo?.uri]);
  useEffect(() => {
    if (!failed) return;
    setRetryReady(false);
    const timer = setTimeout(() => setRetryReady(true), 3_000);
    return () => clearTimeout(timer);
  }, [failed]);

  if (photo && !shouldLoadPhoto) {
    return <View style={[styles.photoShell, { height, backgroundColor: photoBackground }]} />;
  }

  if (photo) {
    return (
      <View style={[styles.photoShell, { height, backgroundColor: photoBackground }]}>
        <Image
          key={`${retryKey}-${fallbackIndex}`}
          onError={(event) => {
            if (isTransientPhotoError(event) && photoRetryCount.current < 1) {
              photoRetryCount.current += 1;
              photoRetryTimer.current = setTimeout(() => {
                photoRetryTimer.current = null;
                setRetryKey((value) => value + 1);
              }, 300);
              return;
            }
            photoRetryCount.current = 0;
            if (fallbackIndex < directFallbackUris.length) {
              setFallbackIndex((current) => current + 1);
            } else {
              setFailed(true);
            }
          }}
          source={{ uri: displayUri || photo.uri }}
          cachePolicy="none"
          priority="high"
          recyclingKey={venue?.id ?? venueId}
          contentFit="cover"
          transition={preferDirectPhotoNames ? 0 : transition}
          accessibilityLabel={`${venueName} venue photo`}
          style={StyleSheet.absoluteFillObject}
        />
        {failed ? <Pressable accessibilityRole="button" accessibilityLabel={`Retry ${venueName} photo`}
          disabled={!retryReady}
          onPress={() => { photoRetryCount.current = 0; setFailed(false); setFallbackIndex(0); setRetryKey(value => value + 1); }}
          style={[StyleSheet.absoluteFillObject, { justifyContent: 'center', alignItems: 'center', backgroundColor: photoBackground }]}>
          <Text
            style={[
              placeholderMode === 'clean' ? styles.unavailable : undefined,
              { color: placeholderMode === 'clean' ? colors.mutedForeground : colors.foreground },
              placeholderMode !== 'clean' && { fontSize: height < 100 ? 10 : 14, textAlign: 'center' },
            ]}
          >
            {placeholderMode === 'clean' ? 'Photo unavailable' : height < 100 ? 'Photo unavailable' : 'Photo temporarily unavailable'}
          </Text>
          {placeholderMode !== 'clean' && height >= 100 ? (
            <Text style={{ color: colors.mutedForeground, marginTop: 6 }}>
              {retryReady ? 'Tap to retry' : 'Please try again shortly'}
            </Text>
          ) : null}
        </Pressable> : null}
      </View>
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
      <Text style={[styles.initial, { color: colors.green700 }]}>{venueName.charAt(0)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  photoShell: {
    overflow: 'hidden',
    width: '100%',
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